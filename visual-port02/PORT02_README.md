# PME Portable P0.1 — PORT-02 visual reference (Delta)

Candidate for convergence; the approved Python/Chromium implementation is the reference, not a new JavaScript port. Camera C was selected by the owner (A 7/10, B 9/10, C 9/10). Natural Motion P0.2.1 is retained exactly. No new style, gesture, rendering algorithm or audio synthesis. No external benchmark.

## Quick start
Extract this ZIP. Python 3, Pillow, Playwright, jsonschema, Chromium and FFmpeg/FFprobe must already be installed. Set `CHROMIUM_PATH` to the local Chromium executable if it is not `/usr/bin/chromium`. No paid APIs or network required at runtime. On Windows use PowerShell `$env:CHROMIUM_PATH='C:\path\to\chrome.exe'`. No installer or browser binary is bundled.

```
python verify_port02.py
python portable/cli.py validate examples/meeting.json
python portable/cli.py compile examples/meeting.json --out output
python portable/cli.py preview examples/meeting.json --out output --frame 48
python portable/cli.py render examples/meeting.json --out output --start 0 --end 48
python portable/cli.py render examples/meeting.json --out output --start 48 --end 96
python portable/cli.py export examples/meeting.json --out output
```
`produce` performs render + export. `snapshot --frame N` emits original Miniature commands. End is exclusive; preview produces a real PNG checkpoint under output/frames/<shot ID>/. Always use a new output for a changed project, or remove invalid checkpoint PNG AND JSON for the affected frame after checking the cause. Do not modify compiled files. The interface is serial; use independent processes and independent output paths for concurrent work.

## Contents
- `runtime/`: approved Miniature, Traffic, Acting dependency, Natural, Natural021 and Cinematic files as extracted from ART-04.1. `ART041_SHA256SUMS.txt` verifies these and the original ART041 project files; original README and limitations are retained.
- `portable/`: new orchestration API, CLI, schema, catalog and tests.
- `examples/`: the approved reference C in a single inline authoring project and an independent 4 s example.
- `fixtures/`: approved and replayed frame ledgers; numerical motion fixtures from the original regression script; global camera, world and snapshot hashes.
- `evidence/`: actual videos, independent probes, test results, integrity records and logs.
- `originals/`: immutable ZIPs and release records; audit material, not loaded during production.

## Qualification
```
python portable/test_portable.py
python runtime/cinematic/test_camera.py .
python runtime/natural021/qualify.py qualification-natural
```
The new suite uses actual rendering. The legacy scripts are unchanged. Do not substitute their implementation with a visual approximation.

## Integration gate
This is a complete reference package for transfer, not the autonomous JS distribution. Beta must port the real algorithms and compare fixtures; Gemma independently qualifies the regressions. PORT-01.2 bridge not included because its transfer was previously blocked; no false claim of integration. PAE not integrated. No external challenge started. See `PORT02_CONTRACT.md`, `PORT02_AGENT_CAPSULE.md`, `PORT02_LIMITATIONS.md`.
