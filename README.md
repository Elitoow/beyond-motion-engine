# Beyond Motion Engine (`PORT-02` Visual + `PAE PORT-03` Audio)

> **Status:** Frozen Technical Candidate (`PORT-02` Visual Reference + `PAE PORT-03` Audio Module).  
> Experimental, deterministic, declarative motion & audio engine developed under **Beyond Systems** by Elito Pavi (`Elitoow`) through multi-agent coordination, fixture parity verification, and independent QA.

---

## Overview

**Beyond Motion Engine (BME)** separates **declarative scene authoring** (compact JSON compatible with small/free LLMs) from **deterministic rendering & audio synthesis**:

1. **Visual Reference Engine (`visual-port02/` — `PORT-02`)**
   - Python/Chromium reference runtime with `Natural Motion P0.2.1`, `Cinematic Camera Motion` (`PME-Camera/0.1`), `Acting`, `Traffic Sign`, and `Miniature` scene layers.
   - Orchestration CLI & API (`portable/cli.py`, `portable/api.py`): `validate`, `compile`, `preview`, `render`, `export`, `produce`, `snapshot`.
   - Includes **108 SHA-256 verified files**, numerical motion fixtures (`fixtures/port_fixtures.json`), and real rendered MP4 evidence (`evidence/C-approved.mp4`, `evidence/C-replayed.mp4`, `evidence/meeting.mp4`).

2. **Beyond Audio Engine (`audio-pae-port03/` — `PAE PORT-03`)**
   - Portable JavaScript audio runtime (`pae.js`, `av.js`, `port02.js`) with deterministic SoundBank ordering (`midi -> audio.length -> note`) and Node/browser PCM parity tooling.
   - **100% CC0 1.0 / Public Domain SoundBank** (`free-sfx-library` + `VSCO-2-CE`) with SHA-256 provenance documented in [`audio-pae-port03/LICENSES.md`](audio-pae-port03/LICENSES.md).
   - Preserves explicit failure & open-item logs in [`audio-pae-port03/FREEZE_MANIFEST.json`](audio-pae-port03/FREEZE_MANIFEST.json) (`preservedFailures` and `openItems`).

3. **Small / Free AI Authoring Examples (`examples-small-ai/`)**
   - Ready-to-use `PME-Portable/0.1` JSON scenes (`01-two-actors-crossing.json`, `02-solo-inspection-zoom.json`) and a compact prompt template designed for lightweight/free LLMs (3B–8B local or free chat tiers).

---

## Multi-Model Stick-Battle Benchmark (`demos/`)

Three different AI models were tasked with authoring, validating, and rendering a stick-figure battle with synchronized PAE sound effects (no music) using `PORT-02` + `FFmpeg`:

| Model | Output Video | Wall-Clock Time | Notes |
| :--- | :--- | ---: | :--- |
| **GPT-6.2 Sol** | [`demos/gpt_battle_sfx.mp4`](demos/gpt_battle_sfx.mp4) | **11m 10s** | Fastest end-to-end authoring, validation, SFX synthesis, and muxing |
| **Gemini 4 Hydrogen** | [`demos/skyrim_battle_sfx.mp4`](demos/skyrim_battle_sfx.mp4) | **19m 32s** | Multi-act stick battle with synchronized SFX |
| **DeepSeek 4.1 Flash (Freebuff)** | [`demos/stick_battle_sfx.mp4`](demos/stick_battle_sfx.mp4) | **103m 44s** | Completed full validation, SFX generation, and MP4 muxing |

### Inline Previews (Full Audio in `.mp4` Links Above)

**GPT-6.2 Sol (`11m 10s`):**
![GPT-6.2 Sol Stick Battle Preview](demos/gpt_battle_preview.gif)

**Gemini 4 Hydrogen (`19m 32s`):**
![Gemini 4 Hydrogen Stick Battle Preview](demos/skyrim_battle_preview.gif)

**DeepSeek 4.1 Flash (`103m 44s`):**
![DeepSeek 4.1 Flash Stick Battle Preview](demos/stick_battle_preview.gif)

---

## Repository Structure

```text
beyond-motion-engine/
├── visual-port02/           # PORT-02 Python/Chromium visual reference runtime, CLI, fixtures, and MP4 evidence
│   ├── portable/            # CLI (cli.py), orchestration API (api.py), schema, catalog, and portable tests
│   ├── runtime/             # Natural Motion P0.2.1, Cinematic Camera, Acting, Traffic Sign, Miniature
│   ├── examples/            # Approved reference projects (meeting.json, reference-C.json)
│   ├── fixtures/            # Frame ledgers, numerical regression fixtures, and hashes
│   ├── evidence/            # Rendered MP4 videos (C-approved.mp4, meeting.mp4) and qualification logs
│   └── verify_port02.py     # SHA-256 integrity verifier (108 files)
├── audio-pae-port03/        # PAE PORT-03 portable JS audio engine, SoundBank, freeze manifest & CC0 licenses
│   ├── PME_PAE_PORT03_Integration/
│   ├── FREEZE_MANIFEST.json # Frozen PORT-03 manifest with preservedFailures & openItems
│   └── LICENSES.md          # Full CC0-1.0 / Public Domain SoundBank audit
├── examples-small-ai/       # Declarative JSON scenes & prompt template for small/free AI models
├── LICENSE                  # MIT License (original PME code) + CC0 note for SoundBank assets
└── README.md
```

---

## Quickstart

### 1. Verify `PORT-02` File Integrity (Python 3.10+ stdlib)
```powershell
cd visual-port02
python verify_port02.py
```

### 2. Validate & Render Visual Scenes (`PORT-02`)
Requires Python 3.10+, `jsonschema`, `Pillow`, `playwright`, local `Chromium`, and `FFmpeg`/`FFprobe`:

```powershell
cd visual-port02
$env:CHROMIUM_PATH = "C:\path\to\chrome.exe"
python portable/cli.py validate examples/meeting.json
python portable/cli.py produce examples/meeting.json --out ../output
```

---

## Honest Scope, Qualification & Limitations

- **Unintegrated Audiovisual `PORT-03`:** `PORT-02` (visual) and `PAE PORT-03` (audio) are published side-by-side as frozen technical candidates. A unified `PORT-03` audiovisual runtime from the Beta port was **not** completed and is intentionally not claimed.
- **Preserved Failures & Open Audio Items:** [`audio-pae-port03/FREEZE_MANIFEST.json`](audio-pae-port03/FREEZE_MANIFEST.json) explicitly documents open audio items (`onset-anomaly`, `luma-level-match`, `true-peak`) and historical debugging failures (`cache-stale-reference`, `fixed-root`, `wrong-instrument-test`, `silent-instrument-skip`).
- **Local Verification:** `verify_port02.py` passed **108/108 files** in the staged distribution. Full visual rendering requires installing `jsonschema`, `Pillow`, `playwright`, Chromium, and FFmpeg locally.

## Project History

- **Public release:** repository created 2026-12-16.
- **Lineage:** Original development dates are not verified; the repository creation date is the only verified date.
- **Last verified push:** 2026-12-16. Status: experimental.
- **Development and AI assistance:** Most code was generated with AI coding assistants (including Codex, ChatGPT and Claude) under the owner's direction; some parts were written by the owner. Line-by-line authorship is not claimed. Owner's contribution: requirements, technical direction, domain knowledge, testing, quality evaluation, integration and decisions.
