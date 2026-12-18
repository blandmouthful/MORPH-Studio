"""
brief.py - the project: the site, the brief, and where each family of forms starts. You
edit this file.

Everything here is a plain number or a plain sentence. The agents read it, the tools check
every form against it, and the board prints it at the top.

Run the team:   python explore.py          (on a Mac: python3 explore.py)
The website:    npm run dev                (see README.md)
"""

MODEL = "qwen3.5:4b"     # the model Ollama runs on this computer. Smaller: "llama3.2"
SITE = "seattle"         # the weather file EnergyPlus simulates every form in (the weather folder)

# The brief. A form that does not fit the site, or is too tall, is refused. The other
# rules are checked and reported, so that you can see what each direction gives up.
BRIEF = {
    "program": "a community pavilion in a park: a hall for 60 people, a small kitchen, toilets and a covered outdoor room",
    "site_length_m": 40,           # east to west
    "site_depth_m": 30,            # north to south
    "setback_m": 3,                # no part of the form within this distance of the site's edge
    "enclosed_area_m2": 220,       # the indoor floor area the program needs, all levels together
    "area_tolerance_percent": 15,  # within this much of 220 m2 counts as the right size
    "covered_outdoor_m2": 80,      # at least this much roof over open ground, for events outside
    "max_height_m": 9,
    "max_span_m": 15,              # rule of thumb: the longest clear span for a simple timber roof
    "max_cantilever_m": 5,         # rule of thumb: the longest overhang without a column
}

# What the client and the community care about, in plain words. Every agent is told this.
# You decide it, not the agents.
PRIORITIES = """
The pavilion should feel open to the park and welcoming from every side.
It should be memorable, but modest in height next to the trees.
The hall and the covered outdoor room should work together for events.
"""

# The design everyone compares against (test 0): a plain box, one level, with no roof
# outside. On purpose, it meets the floor area, span and cantilever but has no covered
# outdoor room.
BASELINE = {"family": "stack", "levels": 1, "length_m": 20, "width_m": 11, "shift_m": 0,
            "level_height_m": 4.5, "shift_toward": "east"}

# Where each family of forms starts. A tool call changes only the settings it names, so an
# agent that tries a canopy starts from the canopy below.
STARTS = {
    "canopy":    {"roof_length_m": 24, "roof_width_m": 12, "height_m": 4.5, "enclosed_share": 0.75,
                  "roof_shape": "flat", "bays": 4},
    "courtyard": {"length_m": 24, "width_m": 18, "ring_depth_m": 4, "height_m": 4.0, "opening": "south",
                  "walkway_m": 0},
    "pods":      {"pods": 4, "pod_size_m": 7, "ring_radius_m": 8, "height_m": 4.0, "middle_roof": "no"},
    "stack":     {"levels": 2, "length_m": 14, "width_m": 8, "shift_m": 3, "level_height_m": 3.8,
                  "shift_toward": "east"},
}
