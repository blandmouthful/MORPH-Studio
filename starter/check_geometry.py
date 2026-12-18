"""
check_geometry.py - checks the forms and checks in forms.py against small examples worked
out by hand, so you can trust (or question) the numbers the agents read. No AI.

    python check_geometry.py        (on a Mac: python3 check_geometry.py)

Each line says what was checked, the answer worked out by hand, and the answer forms.py
gives. If you change forms.py, run this again.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
sys.path.insert(0, HERE)

import brief
import forms

results = []


def check(what, expected, got):
    ok = expected == got
    results.append(ok)
    print(f"[{'ok' if ok else 'X '}] {what}: by hand {expected}, forms.py {got}")


def make(family, **changes):
    return forms.evaluate(forms.make_design(family, changes, brief.STARTS, brief.BRIEF), brief.BRIEF)


def refused(family, **changes):
    try:
        forms.make_design(family, changes, brief.STARTS, brief.BRIEF)
        return "accepted"
    except ValueError:
        return "refused"


def main():
    print("\nForm Studio - checks of the forms and their checks\n")
    r = make("stack", levels=1, length_m=20, width_m=11, shift_m=0)
    check("a plain box 20 × 11 m: enclosed area, m²", 220, r["enclosed_area_m2"])
    check("a plain box: covered outdoor area, m²", 0, r["covered_outdoor_m2"])

    r = make("canopy", roof_length_m=20, roof_width_m=12, enclosed_share=0.5)
    check("a canopy 20 × 12 m, half enclosed (rooms set 1 m in from each long side): enclosed, m² (10 × 10)", 100,
          r["enclosed_area_m2"])
    check("the same canopy: covered outdoor, m² (240 - 100)", 140, r["covered_outdoor_m2"])
    check("the same canopy: span, m (the roof's width)", 12.0, r["span_m"])

    r = make("courtyard", length_m=24, width_m=18, ring_depth_m=4, opening="south", walkway_m=0)
    check("a courtyard 24 × 18 m, ring 4 m, open to the south: enclosed, m² (96 + 40 + 40)", 176, r["enclosed_area_m2"])
    check("the same courtyard: open court, m² (16 × 10)", 160, r["open_court_m2"])

    r = make("courtyard", length_m=24, width_m=18, ring_depth_m=4, opening="south", walkway_m=2)
    check("the same courtyard with a 2 m roofed walkway on the three closed sides: covered outdoor, m² "
          "(north 16 × 2, west and east 2 × 6 each)", 56, r["covered_outdoor_m2"])
    check("the same courtyard: open court, m² (160 - 56)", 104, r["open_court_m2"])
    check("a 3 m walkway on each side of a 10 × 4 m court leaves no court", "refused",
          refused("courtyard", length_m=20, width_m=14, ring_depth_m=5, walkway_m=3))

    r = make("pods", pods=4, pod_size_m=7, ring_radius_m=8, middle_roof="yes")
    check("4 pods of 7 × 7 m: enclosed, m²", 196, r["enclosed_area_m2"])
    check("the same pods, with a roof over the middle (9 × 9 m between the pods): covered outdoor, m²", 81,
          r["covered_outdoor_m2"])

    r = make("stack", levels=2, length_m=14, width_m=8, shift_m=3, level_height_m=3.8)
    check("two boxes 14 × 8 m, the upper one shifted 3 m: enclosed, m²", 224, r["enclosed_area_m2"])
    check("the same stack: ground under the overhang, m² (3 × 8)", 24, r["covered_outdoor_m2"])
    check("the same stack: cantilever, m", 3.0, r["cantilever_m"])

    check("a stack 3 × 3.8 m = 11.4 m high, over the 9 m limit", "refused",
          refused("stack", levels=3, level_height_m=3.8))
    check("two boxes 30 m long, the upper one shifted 6 m: 36 m, on a site 34 m long inside its setbacks", "refused",
          refused("stack", levels=2, length_m=30, shift_m=6, level_height_m=3.0))
    check("pods so close that they overlap", "refused", refused("pods", pods=6, pod_size_m=9, ring_radius_m=8))

    r = make("canopy", roof_width_m=20)
    check("a canopy 20 m wide: span over the 15 m rule of thumb, reported as not met", False, r["checks"]["span"]["met"])

    a, b = make("pods")["descriptors"], make("canopy")["descriptors"]
    check("difference of a form from itself", 0.0, forms.difference(a, a))
    check("difference is the same both ways", forms.difference(a, b), forms.difference(b, a))
    check("difference stays between 0 and 1", True, 0 <= forms.difference(a, b) <= 1)

    print(f"\n{sum(results)} of {len(results)} checks passed.\n")
    return all(results)


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
