# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Run inside Rhino. Imports a MORPH ASCII XYZRGB PLY as one coloured point cloud."""
import os
import Rhino
import rhinoscriptsyntax as rs
import scriptcontext as sc
from System.Drawing import Color


def main():
    path = rs.OpenFileName("Select a MORPH point cloud", "MORPH point cloud (*.ply)|*.ply||")
    if not path:
        return
    scale = Rhino.RhinoMath.UnitScale(Rhino.UnitSystem.Meters, sc.doc.ModelUnitSystem)
    cloud = Rhino.Geometry.PointCloud()
    with open(path, 'r') as stream:
        count = None
        for line in stream:
            if line.startswith('element vertex '):
                count = int(line.split()[-1])
            if line.strip() == 'end_header':
                break
        if not count:
            raise ValueError('Expected a MORPH PLY with vertices.')
        for _ in range(count):
            x, y, z, r, g, b = stream.readline().split()
            point = Rhino.Geometry.Point3d(float(x)*scale, float(y)*scale, float(z)*scale)
            cloud.Add(point, Color.FromArgb(int(r), int(g), int(b)))
    attrs = Rhino.DocObjects.ObjectAttributes()
    attrs.Name = os.path.basename(path)
    sc.doc.Objects.AddPointCloud(cloud, attrs)
    sc.doc.Views.Redraw()


if __name__ == '__main__':
    main()
