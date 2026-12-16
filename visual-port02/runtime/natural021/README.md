# Traffic Sign P0.2.1 — Anatomical Motion Refinement
**Experimental candidate, awaiting independent visual and human approval. Not P0.3.**

P0.2 is preserved byte-for-byte. The only changed rendering route is active walk/run. The original Miniature, glyph proportions, shoulder positions, torso, head, legs, ground anchors, root trajectory, interaction IK and draw order remain unchanged. The new module uses the actual planned foot positions to drive shoulder swing through a stateless symmetric nine-sample weighted window; it constructs the arm segments directly by forward kinematics. During active locomotion both elbows flex toward the front. Entry/exit uses a quintic envelope interpolating the original neutral signed angles; the legacy far-arm bend may still be negative in this short blend, intentionally preserving the historical neutral drawing. No joint is allowed to change branch suddenly.

## Run
Use Python, Pillow, Playwright, jsonschema, Chromium and FFmpeg as in the original P0.2. Set CHROMIUM_PATH if Chromium is not at /usr/bin/chromium. The compiler is offline; no paid API or inference. The comparison generator also uses DejaVu Sans installed locally for labels (font not included).

From the runtime root:
```
python natural021/refinement.py validate natural021/projects/A.json
python natural021/refinement.py produce natural021/projects/A.json --out output
python natural021/qualify.py qualification-output
python natural021/render_comparisons.py comparison-output A
```
The schema and project version are unchanged (`PME-Natural/0.2`). No new actions. Use `natural/natural.py` for the unmodified baseline. Select A/B or A-left/B-left for direction; `transition` is an additional 8 s project. Existing C/D/E are regression cases. For recovery use the same project and output with `render --start N --end M`; checkpoint signature includes refinement.py. Do not reuse P0.2 receipts as P0.2.1 receipts.

## Limits
This is a 2D projection, not motion capture, skeletal dynamics or clinical biomechanics. No new elbow solver for reaching objects, no 3D shoulder rotation, no hand collision, no universal guarantee against overlap. Hands may briefly coincide when projected; that is not automatically an error. Old idle posture is exact, including the original signed far-arm bend during rest and blend. The walk/run transitions retain the historical stop/restart of the lower body, not continuous speed blending. The run remains stylized. No real-time JavaScript port, no Alpha SVG import, no PAE synthesis, no external AI challenge. The diagnostic video for the additional transition was not generated after the time limit; the artistic video is complete. Approval pending.

References for direction, not measured source motion: Yegian et al., Straight arm walking, bent arm running (2019), https://pubmed.ncbi.nlm.nih.gov/31289110/ ; Meyns et al., Arm swing in human walking: what is their drive?, https://pubmed.ncbi.nlm.nih.gov/24865637/ ; sagittal-plane gait kinematics, Hejrati et al. https://pubmed.ncbi.nlm.nih.gov/27367784/. No recording downloaded or retargeted.
