# Small / Free AI Declarative Authoring Guide (`PME-Portable/0.1`)

Because `PME-Portable/0.1` uses a small, deterministic JSON schema, **lightweight or free-tier LLMs** (e.g., 3B–8B local models or free web chat tiers) can author valid animated scenes without writing custom rendering code.

## Compact Prompt Template

Copy and paste this into any small/free LLM:

```text
Generate a valid JSON scene using ONLY the PME-Portable/0.1 schema.
Rules:
- version: "PME-Portable/0.1", fps: 24, frames: <seconds * 24>
- scenes.<name>.version: "PME-Natural/0.2", palette: "black-white", ground: 276, groundLine: true
- actors[]: { id, x (100..540), face (1 or -1), actions: [{ start, end, type: "walk"|"idle", to? }] }
- objects[]: { id, kind: "box", x (100..540), scale (0.3..1.0) }
- shots[]: { id, scene, start, end, localStart } (frame indices)
- camera: { version: "PME-Camera/0.1", fps: 24, frames, segments: [{ start, end, mode: "move"|"hold", camera: { zoom, centerX, centerY } }] }
Return raw JSON only. Scene idea: <DESCRIBE YOUR 3-5 SECOND SCENE HERE>.
```

## Validating & Rendering to MP4

Once the LLM outputs the JSON (or using `01-two-actors-crossing.json` / `02-solo-inspection-zoom.json`):

```powershell
cd visual-port02
python portable/cli.py validate ..\examples-small-ai\01-two-actors-crossing.json
python portable/cli.py produce ..\examples-small-ai\01-two-actors-crossing.json --out ..\out-demo-01
```

Rendered `.mp4` files can be placed in `renders/` (or attached to a GitHub Release) after visual inspection.
