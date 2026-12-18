# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Geometry and model-workflow checks; run python -B verify.py."""
import unittest
from collections import Counter
from math import isclose
from geometry import generate, baseline
from models import graph, sense_graph
from server import sweep


def mesh_volume(mesh):
    """Signed tetrahedra for each face triangle; independent of analytic metrics."""
    volume = 0
    verts = mesh['vertices']
    for face in mesh['faces']:
        a = verts[face[0]]
        for j in range(1,len(face)-1):
            b,c = verts[face[j]], verts[face[j+1]]
            volume += (a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])
                       +a[2]*(b[0]*c[1]-b[1]*c[0]))/6
    return volume


class Checks(unittest.TestCase):
    def test_baseline(self):
        self.assertEqual(baseline()['metrics'],dict(plate_m2=220,height_m=4.5))

    def test_scenarios(self):
        small,large = [generate(dict(void=v))['metrics'] for v in (10,55)]
        self.assertLess(large['material_m3'],small['material_m3'])
        self.assertTrue(isclose(large['plate_m2']/small['plate_m2'],.5,abs_tol=.0001))
        self.assertEqual(large['height_m'],small['height_m'])

    def test_solids(self):
        for p in [dict(),dict(levels=3,twist=-35,coverage=85,thickness=60,void=65)]:
            design=generate(p)
            for m in design['meshes']:
                edges=Counter((a,b) for f in m['faces'] for a,b in zip(f,f[1:]+f[:1]))
                self.assertTrue(all(n==1 and edges[b,a]==1 for (a,b),n in edges.items()))
            self.assertAlmostEqual(sum(map(mesh_volume,design['meshes'])),design['metrics']['material_m3'],2)

    def test_form_families(self):
        results = {}
        for family in ('stack','split','clover','terrace'):
            design=generate(dict(family=family,levels=3,twist=35))
            results[family]=design['metrics']['plate_m2']
            self.assertAlmostEqual(sum(map(mesh_volume,design['meshes'])),design['metrics']['material_m3'],2)
            slabs=[mesh for mesh in design['meshes'] if mesh['kind']=='slab']
            self.assertEqual(len(slabs),6 if family=='split' else 3)
        self.assertEqual(len(set(results.values())),4)
        self.assertEqual(generate({}),generate({'family':'stack'}))

    def test_sweep(self):
        rows=sweep()
        self.assertEqual(len(rows),108)
        self.assertEqual(len({tuple(r.items()) for r in rows}),108)

    def test_invalid(self):
        with self.assertRaises(ValueError):generate(dict(levels=4))

    def test_controlnet_path(self):
        g=graph('edge.png','test',123,.9,'base','canny')
        self.assertEqual(g['6']['inputs']['image'],['2',0])
        self.assertEqual(g['8']['inputs']['positive'],['6',0])
        self.assertEqual(g['9']['inputs']['samples'],['8',0])
        self.assertEqual(g['10']['inputs']['images'],['9',0])

    def test_sensing_path(self):
        g=sense_graph('aerial.jpg','mask.png','mural',5,.85,'base')
        # Only the masked site is repainted; the original aerial stays outside it.
        self.assertEqual(g['7']['inputs']['mask'],['3',0])
        self.assertEqual(g['8']['inputs']['latent_image'],['7',0])
        self.assertEqual(g['10']['inputs']['destination'],['2',0])
        self.assertEqual(g['10']['inputs']['mask'],['3',0])
        # Depth reads the composited painting; both are saved.
        self.assertEqual(g['12']['inputs']['image'],['10',0])
        self.assertEqual({g['11']['inputs']['images'][0],g['13']['inputs']['images'][0]},{'10','12'})


if __name__=='__main__':
    unittest.main(verbosity=2)
