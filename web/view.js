// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// Orthographic CPU rasterizer. Colour and edge guide share the same depth buffer.
export function draw(canvas, meshes, azimuth, guide=false, elevation=.53, frame=null) {
  const w=canvas.width, h=canvas.height, ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(w,h), rgb=pixels.data;
  const depth=new Float32Array(w*h).fill(-Infinity), normals=new Int16Array(w*h);
  const c=Math.cos(azimuth), s=Math.sin(azimuth), ce=Math.cos(elevation), se=Math.sin(elevation);
  const scale=frame?.radius?Math.min(w,h)*.46/frame.radius:Math.min(w/30,h/22);
  const [cx,cy,cz]=frame?.center||[20,15,4];
  function project([X,Y,Z]) {
    const x=X-cx,y=Y-cy,z=Z-cz, front=x*s+y*c;
    return [w/2+(x*c-y*s)*scale,h/2+(front*se-z*ce)*scale,front*ce+z*se];
  }
  for(const mesh of meshes) {
    const points=mesh.vertices.map(project);
    for(const face of mesh.faces) {
      const [a,b,d]=face.map(i=>mesh.vertices[i]);
      const u=b.map((v,i)=>v-a[i]),v=d.map((n,i)=>n-a[i]);
      const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const len=Math.hypot(...n)||1, light=(.28*n[0]-.5*n[1]+.82*n[2])/len;
      const tone=Math.round((mesh.kind==='imported'?140:186)+55*light), tint=mesh.kind==='wall'?6:0;
      const normal=Math.round((n[2]/len+1)*80);
      for(let k=1;k<face.length-1;k++) {
        const [A,B,C]=[points[face[0]],points[face[k]],points[face[k+1]]];
        const ax=B[0]-A[0],ay=B[1]-A[1],bx=C[0]-A[0],by=C[1]-A[1];
        const determinant=ax*by-ay*bx;
        if(Math.abs(determinant)<.00001) continue;
        const x0=Math.max(0,Math.floor(Math.min(A[0],B[0],C[0]))),x1=Math.min(w-1,Math.ceil(Math.max(A[0],B[0],C[0])));
        const y0=Math.max(0,Math.floor(Math.min(A[1],B[1],C[1]))),y1=Math.min(h-1,Math.ceil(Math.max(A[1],B[1],C[1])));
        for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
          const dx=x+.5-A[0],dy=y+.5-A[1],u=(dx*by-dy*bx)/determinant,v=(ax*dy-ay*dx)/determinant;
          if(u<0||v<0||u+v>1)continue;
          const z=A[2]+u*(B[2]-A[2])+v*(C[2]-A[2]),i=y*w+x;
          if(z<=depth[i])continue;
          depth[i]=z;normals[i]=normal;
          rgb.set([tone+9,tone+5-tint,tone-5-tint,255],i*4);
        }
      }
    }
  }
  if(guide) {
    for(let i=0;i<depth.length;i++) {
      const edge=[i-1,i-w].some(j=>j>=0 && (Math.abs(depth[i]-depth[j])>.8 || Math.abs(normals[i]-normals[j])>35));
      const t=edge?255:0;rgb.set([t,t,t,255],4*i);
    }
  }
  ctx.putImageData(pixels,0,0);
  return {depth,w,h,scale,center:[cx,cy,cz],c,s,ce,se};
}

// Recover world coordinates at pixel centres using the submitted view's depth.
export function pointCloudPLY(view, rgba) {
  const {depth,w,h,scale,center,c,s,ce,se}=view;
  if(rgba.length!==w*h*4)throw Error('Render dimensions must match the depth capture.');
  const points=[];
  for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
    const index=y*w+x, distance=depth[index];
    if(!Number.isFinite(distance))continue;
    const across=(x+.5-w/2)/scale, down=(y+.5-h/2)/scale;
    const front=down*se+distance*ce;
    const xyz=[center[0]+across*c+front*s,center[1]-across*s+front*c,center[2]-down*ce+distance*se];
    points.push([...xyz.map(n=>n.toFixed(6)),...rgba.subarray(index*4,index*4+3)].join(' '));
  }
  if(!points.length)throw Error('No model surfaces are visible in this view.');
  return ['ply','format ascii 1.0','comment MORPH metres Z up','element vertex '+points.length,
    'property double x','property double y','property double z','property uchar red',
    'property uchar green','property uchar blue','end_header',...points].join('\n')+'\n';
}
