# dsh-ae-studio

[![CI](https://github.com/WuTong0103/dsh-ae-studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/WuTong0103/dsh-ae-studio/actions/workflows/ci.yml)

**An Adobe After Effects plugin built only for DeepSeek Harness — verified on After Effects 2026.**

English · [简体中文](README.md)

> **Installing for the first time?** Follow the step-by-step guide for non-developers (no Git, Node.js or command line needed): **[English install guide](docs/INSTALL-GUIDE.en.md)** · [中文安装教程](docs/INSTALL-GUIDE.zh.md)

An Adobe After Effects plugin built only for DeepSeek Harness: 72 `ae_*` tools drive AE through a file inbox —
compositions and keyframes, Illustrator object-level splitting, beat-mapped audio, contact sheets, self-contained delivery and aerender renders.
No CEP, no ZXP, no changes to your Adobe installation.

```
DeepSeek Harness session  →  ae_* tools  →  <stateDir>/bridge/{inbox,outbox,heartbeat.json}
                                                   ↘  bootstrap inside AE (scheduleTask poller)
```

## Built only for DSH

- **The tools are DSH tools**: inputs and outputs are declared in tool schemas (types, required fields, output validation); invalid calls are rejected immediately.
- **A skill ships with the tools**: the bundled `ae-studio` skill loads through DSH's skill catalog — layer splitting, audio and delivery steps are there from the start.
- **Workspace comes from the session**: paths resolve against the current DSH session workspace and respect `restrictToWorkspace`.
- **One AE, one bridge, many sessions**: ownership records who is driving and when; hand-over needs `takeover: true`.
- **End to end for an agent**: assets → structured `.aep` → contact sheets → self-contained delivery folder → aerender output.

## What it can do

- **Structured editing** — `ae_apply` takes a batch of ops (comps, solids, text, shapes, keyframes, expressions, effects, parenting, masks, precomps, cameras/lights, audio, track mattes …) as one undo group and backs up the `.aep`; `ae_dry_run` checks first and `ae_verify` reads back what changed.
- **Object-level splitting** — `ae_split_layers` uses Illustrator to promote every object in an `.ai` / `.eps` file to its own top-level layer (the source file is never touched); `ae_layer_map` renders numbered tiles for `Object 1..N`.
- **Asset sources** — `ae_find_audio` (Freesound, CC0/CC-BY), `ae_find_image` (Pixabay images/video), `scripts/fetch-music.ps1` / `fetch-sfx.ps1` (Mixkit); downloads are recorded with source and licence.
- **Audio workflow** — `ae_audio_wav` → `ae_beat_map` (BPM and beat markers) → `ae_sfx` → `ae_duck`.
- **Review** — `ae_preview`, `ae_contact_sheet` (`labels: true` burns in time codes), `ae_diff_frames`.
- **Delivery** — `ae_preflight`, `ae_save`, `ae_collect` (`.aep` + `footage\` + `manifest.json`), `ae_footage_ops {"action":"relink-folder"}` to make a delivered project self-contained, and `ae_render` / `ae_render_batch` via aerender.

See [docs/TOOLS.md](docs/TOOLS.md) for all 72 tools and their parameters, and [docs/DETAIL.md](docs/DETAIL.md) for details (Chinese).

## Install

> New users: follow the **[English install guide](docs/INSTALL-GUIDE.en.md)** (download, SHA-256 verification, extraction, folder selection, AE setup and troubleshooting); the notes below are a summary.

### Requirements

- DSH **0.3.0-rc.1** (tested with this release). `engines.dsh` in `package.json` allows `^0.2.0-rc.2 || ^0.3.0-rc.1`; 0.2.x is inside that declared range but was **not re-tested** for this release.
- Adobe After Effects **2026 (26.5x89 zh_CN)**, tested. Earlier 2024/2025 versions were not re-tested for this release.
- Optional: Adobe Illustrator **2026 (30.8.1)**, tested (needed only by `ae_split_layers`).
- Node.js **>= 22.12** (only needed to run the offline tests from this repository; the plugin runs inside the DSH host).
- In AE: Preferences → Scripting & Expressions → **Allow Scripts to Write Files and Access Network**.

Host dependencies (`peerDependencies`, both marked optional, provided by the DSH installation and **not bundled in the plugin npm package**):
`@deepseek-ai/dsh-tools` `^0.1.0-rc.6 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.3.0-rc.1` and
`@deepseek-ai/schemastery` `^3.18.1 || ^3.18.5-alpha.1`. This release was verified with host-provided `dsh-tools` 0.3.0-rc.3 and `schemastery` 3.20.1; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

### Add it to DSH

```powershell
git clone https://github.com/WuTong0103/dsh-ae-studio.git
```

Then do one of these:

1. In DSH: **Plugins → Add plugin**, and select the cloned directory.
2. Ask a DSH agent to call the `plugin_manager` tool: `{"action":"install_bundle","target":"<absolute path to the cloned directory>"}`.

Alternatively, download `dsh-ae-studio-<version>.tgz` from Releases, verify its SHA-256, extract it with `tar -xzf`, and add the extracted `package` directory the same way.

After installation, **open a new DSH session**: you should see 72 `ae_*` tools and the `ae-studio` skill. Then:

```
ae_status      # runtime, state directory, ownership
ae_launch      # cold-start AE and inject the bootstrap (first run may take 30–90 s)
ae_status      # bridge.alive = true
```

See [INSTALL.md](INSTALL.md) for more configuration (`aeExecutable`, `stateDir`, timeouts, backup retention) and optional environment variables (`DSH_WORKSPACE`, `DSH_AE_ROOT`, `DSH_AI_ROOT`, `DSH_ARCHIVE_MIRROR`).

## Usage

Just describe the goal to DSH, for example:

> Make a 1920×1080, 10-second title animation in AE: dark background, gold title fading in and moving up; give me a preview image and an editable project when done.

Typical chain: `ae_status → ae_launch → ae_inspect → ae_dry_run → ae_apply → ae_verify → ae_preview → ae_save`.

## How it works

- The plugin starts AE with `AfterFX.exe -r bootstrap.jsx`; the script sets `app.exitAfterLaunchAndEval = false` so AE stays open, and the bootstrap polls a file inbox with `app.scheduleTask`.
- If AE is already running without a bridge, `-noui -r` injects into that instance instead of restarting it.
- State lives in `%USERPROFILE%\.dsh-ae\` by default (`owner.json`, `bridge/`, `backups/`); `stateDir` can point to an absolute path.
- AE is single-threaded: scripts cannot be interrupted from outside, and a modal dialog stops the bridge (use `ae_rescue` to rescue the project). See known limitations below.

## Compatibility and known limitations

- DSH `^0.2.0-rc.2 || ^0.3.0-rc.1`; verified on DSH 0.3.0-rc.1 (72 tools, skill, `ae_launch` / `ae_run_jsx`). 0.2.x was not re-tested for this release.
- `.aep` files use the AE 26.x format; media is linked, not embedded (`ae_collect` packages it).
- If AE shows a crash-recovery dialog on launch, choose **Continue** (not Safe Mode); do not kill AE — quit with `ae_quit`.
- Render output-module template names are localised in Chinese AE; `ae_templates` returns `current`, pass it straight to `ae_render`'s `om_template`.
- Some AE installs only expose the `AIFF 48kHz` audio output template; `ae_audio_wav` converts to WAV on the host side.

## Development and self-tests

```powershell
node --import ./test/stubs/register.mjs test/offline.mjs   # offline: 72 tools + template placeholders + guards
node test/preflight.mjs                                     # bootstrap syntax preflight (Windows Script Host / cscript)
npm pack                                                    # inspect the npm package contents
```

The GitHub Actions workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs the Node.js syntax check, offline suite, ES3 preflight and `npm pack` content check on `windows-latest` (Node 22.x / 24.x).
**Live AE / Illustrator tests need those Adobe applications installed locally and do not run in cloud CI**: see `test/live-*.mjs` and `test/split-smoke.mjs`.

Version history: [CHANGELOG.md](CHANGELOG.md) · provenance: [PROVENANCE.md](PROVENANCE.md) · prompt-writing brief: [docs/PLUGIN-BRIEF.md](docs/PLUGIN-BRIEF.md) (Chinese).

## Licence

[MIT](LICENSE) © dsh-ae-studio contributors

Third-party dependency and licence verification (versions, copyright notices, distribution boundary): [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The tool list was informed in part by [Tuanzi010/aemcp](https://github.com/Tuanzi010/aemcp); no code was copied, and AE API behaviour was re-measured on AE 26.5x89 (see [PROVENANCE.md](PROVENANCE.md)).
