# MORPH Studio | ARCH 498

By **Chi Bao Le** · © 2026 · [MIT licence](LICENSE) · see [Licence and citation](#licence-and-citation)

## Continue in Visual Studio Code

Open `MORPH.code-workspace` using **File → Open Workspace from File**. Press **Ctrl+Shift+B** to start the local Python server. The Windows task uses a project virtual environment if available, then the Python named in the `MORPH_PYTHON` environment variable (if set), then the ordinary system Python launcher. To debug with breakpoints, install the recommended Python extensions, select a Python 3.10+ interpreter and use the supplied F5 configuration. Run one server at a time. The existing ZIP is an earlier source checkpoint.

Use the same browser profile and http://127.0.0.1:8789 to access the imported project library and saved iterations. If you used port 8788 for earlier studies, open that original address to export its separate library. Save the active iteration and download any render/run files before refreshing an old tab. Under **Saved iterations**, use **Back up projects and iterations** to download the imported meshes and saved parameter rows together. **Restore a MORPH backup** adds the saved records to another profile. Prompts, pending jobs and render images are outside this library backup.

## From a diffusion render to a Rhino point cloud

1. Run ComfyUI locally with an SD 1.5 checkpoint and matching SD 1.5 Canny ControlNet. See **Connect local AI** below. The default ComfyUI address is http://127.0.0.1:8188. For a different port, set `MORPH_COMFY_URL` in the VS Code environment before launching MORPH (or run `$env:MORPH_COMFY_URL="http://127.0.0.1:8000"` then `.\start-vscode.cmd` in the integrated PowerShell terminal).
2. Import an OBJ or choose the course model. Select a camera angle, save the iteration, and export the corresponding OBJ if you want the MORPH addition in Rhino.
3. In **AI studies**, load the model list, choose the matching files and render. At completion, use **Export render point cloud (.ply)**. XYZ comes from the visible mesh depth captured with the submitted camera. RGB comes from the returned 512 × 512 diffusion image. Each second pixel in each direction supplies one sample where model geometry is visible. This gives one visible-surface cloud per view. Changed silhouettes or invented features in the image do not supply new depth.
4. In the matching Rhino model, run `RunPythonScript`, select `rhino/import_morph_cloud.py`, then select the exported PLY. The script creates one coloured point-cloud object and converts metres to document units. Import the matching OBJ as metres, Z up, if you also want the mesh. For additional coverage, render other views and import their clouds at the same origin. Generated colours can vary between views.

A Windows-local architectural workbench for studying how much floor plate and modeled material a pavilion gives up when its central opening grows. The user shapes a revision, compares it with the Track D box and can ask two local models to critique or visualize the geometry.

## Start on Windows

Extract the whole ZIP into a new folder. Install Python 3.10 or newer if needed. Double-click **Start MORPH.cmd**, leave its console open, then visit **http://127.0.0.1:8788** in Edge or Chrome. From PowerShell in the extracted folder:

```powershell
py -3 -B server.py
```

Use `python -B server.py` if your installation provides the python command. On a machine with npm and python on PATH, `npm run dev` starts the same app. No pip install, npm install, account or GPU is needed for geometry. Ctrl+C stops the server. If the port is occupied, set `$env:MORPH_PORT="8790"` before launching and open that port.

## Import a different base project

In Rhino, select the building or site mesh and use Export Selected to Wavefront OBJ. Export triangles or convex quads. In MORPH, expand **Import a Rhino mesh (.obj)**, choose the file's units and up axis, then choose the file. Use **Base project** to switch between multiple imports and the course baseline. Imports are held in this browser's IndexedDB for this exact address and port. Keep the original files as backups.

The importer handles mesh vertices and faces, including relative OBJ indices. Each file may contain up to 30,000 vertices and 30,000 faces, under 4.5 MB. Imported objects are combined as one reference mesh. Materials, layers, textures, NURBS, .3dm files and Grasshopper definitions require conversion to mesh geometry first.

The revision places the chosen MORPH addition at full scale above the highest vertex, centred on the XY bounding box. Export only the intended building if a site contains taller objects. Placement is conceptual and assumes no roof or structural analysis. The original comparison shows the imported mesh. Metrics measure the addition only. OBJ export includes the base and addition in metre coordinates, Z up. Saved iteration rows retain the base project ID and name. The standard sweep remains the course stack experiment.

## First study

1. Keep two floors, 12° rotation, 30 cm slabs and 50% wall coverage. Set the plate opening to 10%. Save the iteration.
2. Raise the opening to 55%, then save again. Compare the metrics and switch to Top view to inspect the cut. Recall either iteration to inspect it again.
3. Export your saved CSV. The separate sweep export holds 108 controlled alternatives and is also included in `evidence/sweep.csv`. Saved iterations use this browser's local storage for this address and port.
4. Export the OBJ and import it into a Rhino document set to metres. The mesh uses Z up and named slab/wall objects. Grasshopper can reference imported meshes. This exchange has been checked at the file level. Native Rhino import, NURBS conversion and live Grasshopper synchronization have not been tested.

## Connect local AI

**Critique.** Install Ollama for Windows, start its local service, and run `ollama pull qwen3.5:4b`. If the desktop service is stopped, run `ollama serve` in a second console. Open AI studies, enter the architectural intent and select **Request critique**. The server posts the current controls, calculated metrics, intent and baseline to the local chat endpoint. It asks for one numerical revision. Apply that suggestion with the sliders, save it and check the resulting measurements. [Ollama chat API](https://docs.ollama.com/api/chat)

**Diffusion.** Start local ComfyUI with a compatible **SD 1.5 checkpoint** in `models/checkpoints` and an **SD 1.5 Canny ControlNet** in `models/controlnet`. Supply model files separately. Refresh ComfyUI after adding files. If your ComfyUI desktop address uses port 8000, set `$env:MORPH_COMFY_URL="http://127.0.0.1:8000"` in PowerShell before starting MORPH. The default is port 8188. For a different Ollama address, set `MORPH_OLLAMA_URL` before launch.

Choose **Load ComfyUI models**, select the matching files, enter a prompt and seed, then **Render current form**. The server uploads a 512 × 512 white-on-black edge guide derived from the current camera's visible depth and surface orientations. It submits a built-in-node ControlNet graph, polls the returned prompt ID, then retrieves the actual SaveImage output. **Save edge guide** works offline. **Save run JSON** captures the submitted graph, embedded guide, camera, parameters, seed and model filenames. The final PNG also resides in ComfyUI's output directory. For a controlled comparison, keep geometry, view, prompt, models and seed fixed and compare strength 0 with 0.9. Review opening visibility, floor count and silhouette by eye. [ComfyUI local server routes](https://docs.comfy.org/development/comfyui-server/comms_routes)

## Connection to Track D

The supplied course archive had SHA-256 `E99B995739ABB90F0A847A3C0D61B68D0053B19CC49BC22369F0C73CEEFE11C4`. The original archive was read without edits. This package contains byte-identical copies of its `brief.py`, `forms.py` and `check_geometry.py` under `starter/`.

- **Baseline.** The adapter calls the original `forms.make_parts` and `forms.evaluate` on `brief.BASELINE`. The reference is a single 20 × 11 × 4.5 m enclosed box. The program target is 220 m² of enclosed space.
- **Extension.** `geometry.py` calls `forms.make_design('stack', ...)` and `make_parts` to obtain level bounds and centres. Each level becomes a rounded 64-segment plate with a true central opening, a pair of partial perimeter walls and an optional rotation. The walls occupy 5% of the radial depth. Coverage is a fraction of perimeter sampling steps, with endpoints rounded to mesh segments. Height is fixed at 3 m per level.
- **Application.** `server.py`, `web/` and `models.py` implement the new workbench, mesh viewer, measurements, exports and local inference calls. MORPH extends the starter stack with four selectable studies: the original stack, a split pavilion with two independent courtyard wings, a three-lobed court and a terraced landform. The latter shrinks each upper footprint by 21% of the ground floor dimensions per level. All four use the same mesh and measurement pipeline. The 108-row controlled sweep remains a stack-only reference. Saved iterations and their CSV carry the selected family. Canopy, courtyard and pods are still defined in the copied starter kernel. The course's original web UI, agent team, boards and EnergyPlus pipeline belong to the original archive. The full Assignment 4.A team/simulation run is outstanding.
- **Measurement.** Plate area includes wall footprints. Opening area sums the holes on each level, which can rotate or shift. It does not establish a continuous vertical shaft. Solid volume adds modeled slab and wall solids. The enclosure, structural loading, circulation, shade, energy and code compliance of the revised geometry require separate evaluation.

## Test results and EDA

Run `py -3 -B starter/check_geometry.py` and `py -3 -B verify.py`. The first reproduces **22/22** course geometry checks. The second passed all **seven** extension checks, including signed mesh volume, closed mesh edges, baseline dimensions, invalid inputs, two design scenarios, sweep uniqueness and ControlNet graph routing.

| Geometric alternative | Total plate m² | Sum of openings m² | Solid volume m³ | Height m |
| --- | ---: | ---: | ---: | ---: |
| Course baseline box | 220.00 | 0.00 | — | 4.5 |
| Two levels, 10% opening | 361.66 | 40.18 | 161.39 | 6.0 |
| Two levels, 55% opening | 180.83 | 221.01 | 107.14 | 6.0 |

At fixed outer footprint and wall settings, increasing opening fraction from 10% to 55% should halve retained plate area (45/90). The measured area fell by half, and modeled volume fell by 54.25 m³. The baseline supplies overall scale. Its room representation does not specify construction thickness for a comparable material volume.

**Sweep.** Three level counts × four opening fractions × three thicknesses × three wall coverages give 108 rows at 12° rotation. The chart groups rows by opening and reports mean total plate area. Plate area is insensitive to slab thickness at fixed plan. Opening fraction and floor count determine plate area by construction. This deterministic sample supports sensitivity analysis. It supplies no measured energy or occupancy labels.

**Browser verification.** In Edge, the live server returned a visible model and metrics. Changing the opening produced the values above. Saving, recalling, reload persistence, plan view, OBJ and both CSV downloads worked. A 390 px viewport showed no horizontal overflow. Both disconnected-service messages appeared. No browser JavaScript exceptions occurred during this check.

## Live AI loop (2026-12-08)

All files are in `evidence/live-2026-12-08/`. Machine: RTX 5070 Ti Laptop (12 GB), Windows 11. Services: Ollama 0.40.21 with `qwen3.5:4b`, ComfyUI portable 0.47.0 (PyTorch 2.14.1+cu130), `v1-5-pruned-emaonly.safetensors` and `control_v11p_sd15_canny.pth` (both SHA-256 checked against Hugging Face). Each step was driven through the real MORPH page on port 8789 in headless Edge, clicking the same buttons as a user. The driver scripts are in `scripts/`.

**ControlNet 0 vs 0.9.** Fixed study: stack, 2 levels, 28% opening, 12° rotation, 30 cm slab, 50% walls. Orbit −30°, axonometric, seed 498, default intent prompt, 20 Euler steps, CFG 7. Only the strength changed.

| Strength | Result | GPU time |
| --- | --- | ---: |
| 0 (`render-strength-0.png`) | A gallery interior with figures. None of the model's levels, opening or silhouette are present. | 10 s |
| 0.9 (`render-strength-0.9.png`) | A white plaster model that follows `morph-edge-guide.png`: two rotated plates, the central opening, both partial walls and the outline. | 6 s |

The 10 s time includes the first model load. The run JSONs (`run-strength-*.json`) contain the submitted graph, embedded guide, camera, parameters, seed and model filenames. Geometry preservation was judged by eye. No pixel metric was computed.

**Point cloud in Rhino 8.** Each render exported a 13,943-point PLY from the same depth capture (`cloud-strength-*.ply`). `scripts/rhino_overlay.py` built the matching `morph-form.obj` as six meshes in Rhino 8.37 (metres). It then ran `rhino/import_morph_cloud.py` once per PLY. `rhino-overlay-mesh-cloud0.9.png` shows the cloud lying on the slab and wall faces that MORPH's camera saw. Faces hidden from that camera have no points. Both clouds share identical XYZ, since depth comes from the mesh, and differ only in colour. The scene is saved as `morph-overlay.3dm`.

**Critique and one revision.** The page's **Request critique** button was used on the fixed study (`critique-1-before.json`, 74 s including the model load). Qwen's numerical recommendation was "reduce the plate area by 50 m²". MORPH has no plate-area control, and in this study plate area is about 401.8 m² × (1 − opening). The opening was therefore raised from 28% to 40%, the closest whole-percent setting, and saved as an iteration.

| Iteration | Opening | Plate m² | Opening area m² | Solid volume m³ | Height m |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before | 28% | 289.32 | 112.52 | 139.69 | 6.0 |
| After Qwen's edit | 40% | 241.10 | 160.74 | 125.22 | 6.0 |
| Change | +12 pts | −48.22 | +48.22 | −14.47 | 0 |

The revision achieved 96% of the requested 50 m² reduction. The follow-up critique (`critique-2-after-void40.json`, 2 s with the model warm) recommended reducing height to 5.0 m. MORPH fixes height at 3 m per level, so that edit can only be expressed as a level count and was not applied.

**Critique errors.** These responses are evidence of model behaviour, not design advice. The first critique called the 139.69 m³ total solid volume an "increase", but the baseline has no comparable material volume. Both critiques made structural claims that the system prompt excludes. The second attributed the plate-area difference to "thickness and twist", but the 108-row sweep shows plate area is insensitive to slab thickness, and the difference comes from opening fraction and level count. A 4B local model also ignores some instructions. Measured metrics should stay the source of truth.

**Restarting the services.** Run `ollama serve` if the Ollama tray app is not running. Start ComfyUI with `run_nvidia_gpu.bat` in your ComfyUI portable folder (default port 8188). Then start MORPH and use **Load ComfyUI models**.

## Site sensing (draft prototype, next phase)

Open http://127.0.0.1:8789/. Since 2026-12-08 the website is this page only. The earlier workbench (`web/index.html`, `studio.js`, `view.js`) stays on disk but is not served. The page runs one pipeline, after the SCI-Arc film *Chroma_Chronicles*.

**Pipeline order (rebuilt 2026-12-08).** The first version did several steps at once: one painting per storey, a cloud stacked in storey slabs, and agents growing all storeys together into a fixed catalogue. The cloud therefore conformed to the storey box, and the catalogue could not respond to what was built. Each step now finishes before the next one reads it:

1. **Site.** Upload an aerial JPEG or PNG. It is scaled so its long side is 640 px, with both sides multiples of 64. Click around the site and click the first point again to close the boundary. Set the image's real width in metres.
2. **Sensing.** One prompt gives one painting. ComfyUI repaints only inside the boundary: SD 1.5 img2img with a latent noise mask, and the aerial composited back outside. No depth model is used.
3. **Point cloud from colour regions** (`regions`, `cloud` in `web/morph.js`):
   - The painting is averaged on a grid of 4 px (about 0.9 m) and clustered into **Colour regions** colours by seeded k-means. The clusters are split into connected regions, and small regions merge into their longest neighbour.
   - Each region gets a score: 0.45 × saturation + 0.3 × darkness + 0.25 × texture. Regions are ranked by score. The lowest share (**Open ground**, default 20%) stays at ground level. The others rise towards **Tallest region** by rank, with ±25% jitter from the seed. Inside a region, darker cells rise a little higher, and a few busy cells become spires.
   - Points go on the tops (sampled painted colours) and down every drop to a lower neighbour, darkening towards the ground. Streaks hang below the tops, and dust floats above. **Cloud softness** scales the scatter, streaks and dust. The view opens near eye level, like the film frame. The cloud exports as PLY.
4. **Floor plans** (`plans`). The height field is sliced every 3 m storey. A plan cell (**Plan cell**, default 3 m) is floor on a storey when more than half of its ground is taller than that storey's mid-height. The shares are then blurred (**Smoothing** passes), and islands below **Smallest island** are dropped. Plans are drawn per storey in one of two ways (**Drawing**):
   - **Linework** (`linework`, the default). Each storey is resampled at a quarter of the cell (0.75 m) straight from the height field, so the outline follows the painted regions instead of the cell grid. Outline runs shorter than 2.25 m are left out, so diagonals break into fragments. Inside, rooms come from a random binary split down to about the **Room size**, plus walls on region edges if that box is ticked. Walls get **Doors** (gaps) and **Broken walls** (cut back from one end), with a few poché blocks. **Plans SVG** exports every storey in metres.
   - **Cells**. The cell grid in the region colours, with region edges as thin lines.

   Linework is a drawing only: the agents in step 5 still build on the cells.
5. **Agents and catalogue** (`Builder`). There is no preset catalogue:
   - A module type is a 2D cellular automaton on a 4 × 4 torus with a birth/survival rule (for example B34/S46). The pattern is the module's floor, and each next generation is the layer above, six layers to a 3 m storey.
   - Storeys are built one at a time, ground floor first. A plan cell is buildable when it is on the ground, on a module whose top layer is at least 25% solid, or cantilevered one cell from a carried neighbour.
   - Agents (**Agents per storey**) walk to buildable cells. At each cell, an agent tries every type in four rotations. The score is how well the type's floor lands on the top of the module below (60%) and how well its side faces match the modules beside it (40%). A penalty (**Variety** × the type's share of the storey so far) is subtracted.
   - If the best score is below **Fit to reuse a type** and the catalogue has room (**Most types**), the agent grows a new type: its floor continues the top of the module below, and its rule mutates the best type's rule.
   - A share of new types (**Caps among new types**) must end sparse, so nothing stands on them. The upper storeys therefore follow what was built, not only the plan, and the seed changes the massing as well as the catalogue.
   - The 3D view shows exposed voxel faces, with optional floor plates, coloured by type, by painting or white. The **Catalogue** view stands each type in the order it was grown, with a bar for its count. The OBJ export has one group per type, named with its rule, and shared vertices. A live plan per storey shows each module's floor pattern, cantilevers outlined, unbuilt plan cells crossed and the agents.
6. **Building** (`tectonics` in `web/morph.js`; added 2026-12-08, replacing the Variants section). The finished assembly is read as a building:
   - Storeys fall into base, middle and crown zones, each with its own material colour.
   - Slabs are continuous under built cells and over the roofs below, with an overhang at open edges.
   - Each module is hollowed. Sub-cells that its automaton fills on most layers stay as cores (fewer as **Hollow rooms** rises), and its footprint edges become partitions.
   - Outer sides become one panel per sub-cell, and the most porous **Glazing** share becomes glazed bays. These show as frames only, so the rooms show through, unless **Glass panes** is on; the crown always gets dark glass. Base facades are set 0.9 m behind the slab edge.
   - Open roofs become terraces with planting (**Planted terraces**) and glass rails, and ramps climb from two terraces onto the roof above.

   **What should it become** is a plain-language brief. Ollama (qwen3.5:4b, local) reads it into these controls and a render prompt. It answers in a fixed JSON schema, and `models.brief` clamps every value. The model only chooses settings, never geometry, and every control can be changed afterwards. **Render view** sends the framed view to SD 1.5: img2img (default denoise 0.7) plus the canny ControlNet, with a Sobel edge guide taken from the view (`/api/visualise`). The building exports as OBJ with one group per material.

The old pipeline (per-storey intents, depth mode, the ten-typology module rule table, connections and the organic form) is kept in `web/legacy/` and is not served. Its evidence is still in `evidence/site-sensing-draft/` (`variants/`, `organic/`).

**Tested (2026-12-08).** Runs used headless Edge on the synthetic test aerial (not a real site), with no JavaScript errors. `verify.py` passes (8 tests). Sensing plus building took about 7 s and gave:

- 33 regions from 7 colours (7 open), heights 0–27.6 m, about 89,000 points
- plans on 7 storeys of 3 m cells
- seed 7: 1,176 modules, 10 types, mean fit 0.87, 65 plan cells unbuilt, 103 cantilevers

The PLY and OBJ (6 MB) exports were produced.

Catalogue seeds on the same plans (from the former Variants section, now in `web/legacy/site-variants.*`):

| Seed | Modules | Storeys | Unbuilt cells | Cantilevers | Mean fit | Most used type |
| --- | --- | --- | --- | --- | --- | --- |
| 7 | 1,176 | 7 | 65 | 103 | 0.87 | B346/S46 × 690 |
| 21 | 1,241 | 7 | 0 | 35 | 0.73 | B56/S137 × 394 |
| 64 | 688 | 2 | 553 | 27 | 0.81 | B34/S02 × 356 (a cap: the building stops at two storeys) |
| 135 | 1,234 | 7 | 7 | 43 | 0.87 | B2/S123578 × 933 |

Four prompt variants (4 SD runs) took 16 s, giving 1,018–1,326 modules on 7–9 storeys. The cubist prompt left 615 plan cells unbuilt. Screenshots and the CSV are in `evidence/site-sensing-draft/restructure/` and `restructure-prompts/`.

**Kit of parts: image to 3D (2026-12-08).** The user found the building step too regular. The fix was to spend AI on images and 3D rather than on a bigger language model.

- **Model:** Hunyuan3D-2.0 (Tencent), run with ComfyUI's native nodes. No custom node is needed. The 4.59 GB `hunyuan3d-dit-v2_fp16.safetensors` comes from [Comfy-Org/hunyuan3D_2.0_repackaged](https://huggingface.co/Comfy-Org/hunyuan3D_2.0_repackaged) and is installed in `ComfyUI/models/checkpoints/`.
- **One part:** one ComfyUI job.
  1. SD 1.5 paints one object, either from the part prompt or img2img from a crop of one colour region of the sensing painting, with everything else white.
  2. Hunyuan3D turns the image into a voxel field (octree 256), then a mesh (surface net).
  3. `DecimateMesh` cuts it to about 2,500 faces, and `SaveGLB` saves it.

  `models.part_graph` builds the graph, and `models.glb_mesh` reads the GLB and converts Y-up to Z-up. Before each part the server asks Ollama to unload its model to free GPU memory.
- **Which type gets which part:** part k belongs to the k-th most used type. Its prompt starts with words read from that type's automaton (dense, porous or folded; crown, legs or cantilevers). The language model's brief also writes the part prompt.
- **Placement:** every module of the type becomes an instance of the part, drawn with WebGL instancing (`Viewer.addInstances`). The part is scaled to the module, turned with the module and coloured from its own image.
  - **Part size** places bigger parts on fewer modules (one in size² on average), so they overlap.
  - **Slabs and terraces with parts** off gives a pure aggregation of parts.
- **Export:** the kit as OBJ, each part in a 1 m box, plus a CSV of placements (part, position, scale, rotation) for Rhino.

**Tested (2026-12-08).** Runs used headless Edge with no JavaScript errors, on an RTX 5070 Ti Laptop (12 GB).

- One part took 41–49 s, so 4 parts took 174–186 s.
- From the prompt, the parts came out as biomorphic shells, a hook and a lattice bowl.
- From the painting, the pink, cobalt and ochre regions became curved shells in their own colours.
- At part size 2: 278–281 parts were placed for 1,176 modules.

Screenshots, renders and exports are in `evidence/site-sensing-draft/parts/` and `parts-colour/`. To repeat the run, set `PARTS=4:prompt` or `PARTS=4:painting` and run `run_site.py`.

**Limits.** Hunyuan3D gives one closed or shell-like mesh per image. Thin shells can show speckled shading where two surfaces lie close together. Parts are stretched to fill the module box, so proportions change. Placement still follows the agents' grid of modules. Nothing checks that parts touch, carry each other or enclose usable space.

**Tested: Building (2026-12-08).** The default brief ran end to end with no JavaScript errors (seed 7, 7 storeys, 14,112 m² of slab).

- At **Glazing** 0.55 the facade had 1,656 glass and 1,360 solid panels (55% glass).
- Ollama read the brief in 3–6 s. It set base 2 and crown 3 storeys, slab 0.6 m, overhang 1.2 m, glazing 0.85, hollow 0.4 and planting 0.9, and wrote a render prompt. The result was 359 of 392 terraces planted and 7 ramps.
- The SD + ControlNet render took 4–6 s.

Screenshots, the render and the OBJ are in `evidence/site-sensing-draft/building/`. To repeat the run, set `BRIEF=1 RENDER=1` and run `run_site.py`.

**Design.** The page uses three outside sources, all stored locally so it works offline:

- [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (@heydamir), CC BY 4.0, guided the visual design passes. They set a graphite neutral ramp, one ember accent, sentence case and a 4 px grid.
- The tokens follow Meta's [Astryx](https://github.com/facebook/astryx) neutral theme (MIT), for its look only: Figtree type (OFL, in `web/vendor/`) and radii of 6, 8 and 14 px.
- Each empty viewport shows our own line drawing of its step (`web/figures.js`), which plays as the pointer moves across it:
  - the site boundary being drawn
  - one painting whose colour regions rise
  - the cloud going soft
  - the mass sliced into plans that spread apart
  - three cellular-automata modules growing layer by layer
  - variants lifting

  The stylesheet is `web/site.css`.

**Limits.** Heights come from a ranking of colour, not from depth or any measured quantity. The plans are slices of that height field. The modules are cellular-automata patterns chosen by local fit. Nothing checks structure, programme, circulation or daylight. "Carried" means only that 25% of the top layer below is solid, so a cap can still sit over open plan. Type matching is pattern agreement, not architectural intent. With low **Variety**, one torus pattern tends to fill a storey, because it always meets itself cleanly.
## Studio: mass first, catalogue after (/studio)

http://127.0.0.1:8789/studio keeps steps 1–3 of /site, draws step 4 as linework only (storey grid fixed at 3 m cells, 1 smoothing pass, islands under 4 cells dropped) and changes the order after them. /site is unchanged. The studio has seven steps: site, sensing, point cloud, floor plans, kitbashed mass, catalogue, derivative.

5. **Agents kitbash the mass** (`web/kitbash.js`). There is no catalogue yet. Each round, every agent weighs ten fragments cut out of the cloud's volume on the 0.75 m linework grid. A fragment is a box around a site column, either straight through or along one painted region, then turned, mirrored or laid on its side. The agent places the fragment that best fills open plan floor, less spill past the plans and overhang, plus contact with the mass. One agent carves fragment-shaped voids. The weights are the intent: the defaults, or qwen reads a written brief once (`POST /api/intent`), after which the rules run alone. There are no weight sliders; the stats list the weights in use. The view shows each fragment's path from where it was cut to where it landed, and a section through every storey. Exports: `morph-studio-mass.obj` (one group per fragment) and `morph-studio-fragments.json`.
   - When the agents finish, the mass is cracked into shards silently (`web/transform.js` with `TF_DEFAULTS`, seeded by the agent seed) for the catalogue to read. The former Transformation step, its intent and its sliders were removed.
6. **Catalogue** (`web/catalogue.js`). The catalogue is read from the cracked mass with no preset vocabulary.
   - **Locations:** every end and junction of the linework is a plan event. The strongest events that stand on mass are kept, spread out across the site.
   - **Chunks:** each location takes the mass in a box of the **Reach** size around it, over its storey and the one above.
   - **Measures:** each chunk is described only by abstract numbers: density, skin, stretch, rise, hang, seams, cracks, lift and plan events.
   - **Families:** k-means on those numbers gives families with codes, not types.
   - **What works:** the system keeps families that recur, hold together and stand apart (√share × coherence × distinctness), the top **Kept share**.
   - **The LLM's own reading:** **Let the LLM formulate** sends qwen only the codes and numbers (`POST /api/catalogue`). It writes its own criterion of what works, decides per family, coins invented names and writes a prompt per family through matter and behaviour. Names that use building-element words are refused.
   - **Units** (`web/units.js`): where to inhabit. The plan's rooms (the linework's split boxes, every storey) are read against the mass; a share (**Inhabited rooms**) become units, a floor with headroom the derivative keeps clear. How complete each feels is read, not chosen: a wall where the mass beyond is solid or the plan draws one, a door at a plan gap, a window where the mass beyond is thin, a low wall or nothing where both are open (**Openness** leans it). A roof where mass covers it, posts at open corners under a roof, a stair where a unit stands over another. Units cluster into **Unit families** by enclosure, cover, support, walls, openness and size.
   - **View:** an orthographic isometric sheet, white on black: one row per unit family, most complete at top, then a row of the pieces (a family's chunk of mass until its piece is made). The plans show every unit in its family's colour (dashed: no roof). The scan and SD images are inputs only and are not shown.
   - **Pieces:** each kept family's most typical chunk is drawn as a LiDAR-like scan (surface points coloured by depth). SD reads the scan loosely (img2img, **Scan reading** denoise) and Hunyuan3D lifts it into one piece, about 40–45 s each.
   - **Exports:** `morph-studio-catalogue.json` (criterion, families, measures, locations) and `morph-studio-catalogue-pieces.obj`.
7. **Derivative** (`web/derive.js`). Rebuilt from the catalogue only. It waits for the catalogue: it builds when step 6 makes its first piece, and again as each one arrives. A new catalogue clears it. The only controls are seed, view, grain, render mode and the chunk preview; every other parameter comes from the genome.
   - **Library:** every kept family's Hunyuan3D piece, turned into voxels (surface sampling and an outside flood fill). A family without a piece can be previewed with its most typical chunk of mass (tick box, off by default).
   - **Packing:** agents pack library pieces into the mass on a 0.375–0.75 m **Grain**, large first and smaller as it fills (**Smallest/Largest piece**), anchored at the family's catalogue locations or at unfilled mass. Each piece may turn or mirror. The family's own *stretch* and *hang* measures decide how far it is stretched into an arm or hung below what is there. A placement is kept only if it mostly fills mass, unless it is an arm or a hang. The agents stop at **Fill**.
   - **Units first:** the units' habitable volume, plus 2 m in front of every open or low side, is kept clear: pieces pack and plate only the poché around it, and the units are drawn as white slabs, walls, posts and stairs (OBJ group `units`).
   - **Systems** (`web/systems.js`): multiples that work together into one mutation. Five systems grow over the same site, each shaped by the kept family whose numbers suit it: **cores** (rises most; its piece's plan silhouette extruded and stepped by its height profile, where units stack and plan events gather, rising past the mass), **floor plates and decks** (stretches most; one plate per storey from the plan floor, decks reaching past it where there is no mass, outlined by the family silhouette tiled), **columns and podium** (densest; a grid wherever something stands over an open gap, the ground opened in 6 m blocks), **facade ribs** (most skin and seams; vertical ribs on outer faces, deepened where the silhouette falls), **organic growth** (hangs and cracks most; tendrils growing down from undersides, branching). Cores and the podium hold their volume, so pieces pack around them. **View:** *Mutation* fuses everything; *Multiples* is an orthographic sheet with the mutation first, then each system on its own. OBJ groups per system.
   - **Genome** (`web/genome.js`): every derivative parameter (fill, piece scale, stretch, hang, lead, joints, plating, depth, fins, bars, bevel, greebles, and the five systems) is read from this design: the kept families' raw measures on a common scale, how far apart the families are and how open the units are. The seed mutates them a little (0.12). Missing values fall back to `DERIVE_DEFAULTS` and `SYS_DEFAULTS`. The stats print the values used. The manual sliders were removed.
   - **Detail:** every plate, fin and bar is a chamfered box (bevel, `Mesh.bbox` in morph.js). Long plates are split into panels at thin seams, each pushed out a little more or less. Panels carry greebles: small blocks and pipe runs.
   - **Viewer, clay mode** (`web/sitegl.js`, steps 6 and 7): once the view is still, it is drawn with a sun shadow map (fitted to what the camera sees, soft 5×5 filter), screen-space ambient occlusion (16 samples on linear depth and view normals), thin outline edges where the surface turns or steps, and 2× supersampling. While orbiting it draws the fast way.
   - **Views:** *Mutation* (fused), *Multiples* (a labelled orthographic sheet: the mutation, then each layer: packed pieces, units, plates and decks, cores and columns, facade ribs, organic growth), *Exploded* (the layers lifted apart with drop lines).
   - The melted field, per-family surface languages and the swarm syntax were tried and taken out (the result was harder to push than the packed and plated version); their code is in `web/legacy/field.js` and `web/legacy/syntax.js`. The SD render of the derivative and its projection onto the model were removed too: the focus is the 3D object. `REFINE=1` (or `only`) tests the refined derivative.
   - **Lead family:** the strongest kept family is picked most while the mass is empty and is the only one allowed the largest scale; the others fill in smaller.
   - **Joints:** a share of pieces pull back one cell where they meet an older piece, so each silhouette stays legible. Packing aims slightly past the fill to make up for it.
   - **Plating by family:** each family plates its own surface from its own numbers: skin sets how much is plated, seams fine strips or broad bands, lift the depth, rise vertical strips, cracks the gaps between plates, stretch the fins, low density an open bar lattice instead of plates, hang the hanging bars. Plates stop at piece joints; bars run across neighbouring pieces.
   - **Render:** white clay with ambient occlusion from the voxels plus the viewer's clay mode, on white or black, or tinted by family.
   - **Export:** `morph-studio-derivative-<seed>.obj` (groups `body` and `plating`; 20–60 MB at the 0.5 m grain, over 100 MB at 0.375 m).

Test: `evidence/live-2026-12-08/scripts/run_studio.py <url> <aerial> <outdir>`. Set `INTENT=1` to also run the LLM intent, `CATLLM=1` for the catalogue reading, `PIECES=n` to make n pieces, `GENOME=1` to compare seeds and catalogue readings. The derivative is always tested: it checks that it waits for pieces, builds from pieces when made (otherwise from the chunk preview), and, in chunk mode, a second catalogue reading at the same seed; `DERIVE=1` adds the per-piece raw / voxel / plated comparison. `run_studio_offline.py` predates the step cuts and still drives the removed Transformation controls.

## Still outstanding

Assignment 4.A reproduction: run the original course team and EnergyPlus setup independently and keep its board alongside the MORPH results.

## Licence and citation

MORPH Studio is (c) 2026 Chi Bao Le and released under the [MIT licence](LICENSE). You may use, change and share it, but every copy or substantial portion must keep the copyright notice and the licence text. The `starter/` folder is the ARCH 498 Track D starter by the course staff, and the Figtree font is under its own OFL licence; neither is covered by the MIT licence.

If you use MORPH Studio or build on it in a project, paper or portfolio, please credit it as:

> Le, C. B. (2026). *MORPH Studio: From an AI reading of a site to a building made from its own kit of parts* [Software]. https://github.com/blandmouthful/MORPH-Studio

GitHub's **Cite this repository** button (from `CITATION.cff`) gives the same citation in APA and BibTeX.
