# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Run inside Rhino 8. Overlay MORPH PLYs on the matching OBJ using the project's import script."""
import os
import Rhino
import rhinoscriptsyntax as rs
import scriptcontext as sc
import System

# Paths are found from this script's own place in the project, so it runs from any folder.
try:
    HERE = os.path.dirname(os.path.abspath(__file__))
except NameError:
    HERE = rs.BrowseForFolder(message="Select MORPH-Studio/evidence/live-2026-12-08/scripts")
EVID = os.path.dirname(HERE)
SCRIPT = os.path.normpath(os.path.join(HERE, "..", "..", "..", "rhino", "import_morph_cloud.py"))
log = open(os.path.join(EVID, "rhino-log.txt"), "w")

try:
    sc.doc.ModelUnitSystem = Rhino.UnitSystem.Meters
    # OBJ in metres, Z up: build meshes directly.
    verts, meshes, name = [], [], None
    for line in open(os.path.join(EVID, "morph-form.obj")):
        t = line.split()
        if not t: continue
        if t[0] == "o":
            name = t[1]; meshes.append((name, Rhino.Geometry.Mesh(), {}))
        elif t[0] == "v":
            verts.append(Rhino.Geometry.Point3d(*map(float, t[1:4])))
        elif t[0] == "f":
            _, m, idx = meshes[-1]
            ids = []
            for k in t[1:]:
                g = int(k) - 1
                if g not in idx:
                    idx[g] = m.Vertices.Add(verts[g])
                ids.append(idx[g])
            if len(ids) == 3: m.Faces.AddFace(ids[0], ids[1], ids[2])
            else: m.Faces.AddFace(ids[0], ids[1], ids[2], ids[3])
    mesh_layer = sc.doc.Layers.Add("MORPH mesh", System.Drawing.Color.FromArgb(120, 120, 120))
    for n, m, _ in meshes:
        m.Normals.ComputeNormals(); m.Compact()
        a = Rhino.DocObjects.ObjectAttributes(); a.Name = n; a.LayerIndex = mesh_layer
        sc.doc.Objects.AddMesh(m, a)
    log.write("meshes %d\n" % len(meshes))

    ns = {"__name__": "morph_import"}
    exec(compile(open(SCRIPT).read(), SCRIPT, "exec"), ns)
    clouds = {}
    for s in ("0", "0.9"):
        ply = os.path.join(EVID, "cloud-strength-%s.ply" % s)
        ns["rs"].OpenFileName = lambda *a, **k: ply
        before = set(o.Id for o in sc.doc.Objects)
        ns["main"]()
        new = [o for o in sc.doc.Objects if o.Id not in before]
        clouds[s] = new[0]
        log.write("cloud %s points %d\n" % (s, new[0].Geometry.Count))

    view = sc.doc.Views.Find("Perspective", False) or sc.doc.Views.ActiveView
    sc.doc.Views.ActiveView = view
    vp = view.ActiveViewport
    vp.DisplayMode = Rhino.Display.DisplayModeDescription.FindByName("Shaded")

    def shot(fname, show):
        for s, o in clouds.items():
            if s in show: sc.doc.Objects.Show(o, True)
            else: sc.doc.Objects.Hide(o, True)
        lay = sc.doc.Layers[mesh_layer]; lay.IsVisible = "mesh" in show; lay.CommitChanges()
        vp.ZoomExtents(); sc.doc.Views.Redraw()
        bmp = view.CaptureToBitmap(System.Drawing.Size(1400, 900))
        bmp.Save(os.path.join(EVID, fname)); log.write("saved %s\n" % fname)

    shot("rhino-overlay-mesh-cloud0.9.png", ["mesh", "0.9"])
    shot("rhino-cloud-strength-0.9.png", ["0.9"])
    shot("rhino-cloud-strength-0.png", ["0"])
    for o in clouds.values(): sc.doc.Objects.Show(o, True)
    lay = sc.doc.Layers[mesh_layer]; lay.IsVisible = True; lay.CommitChanges()
    opts = Rhino.FileIO.FileWriteOptions()
    log.write("3dm %s\n" % sc.doc.WriteFile(os.path.join(EVID, "morph-overlay.3dm"), opts))
except Exception as e:
    import traceback; log.write("ERROR\n" + traceback.format_exc())
finally:
    log.write("done\n"); log.close()
