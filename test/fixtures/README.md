# test fixtures

All files in this directory are **original to dsh-ae-studio**, released under the repository's MIT license.
No third-party artwork, presets, fonts or stock assets are included here.

These three assets replace earlier fixtures of unknown origin (removed from the public snapshot on
2026-12-25). They were authored for the test suite the same day:

| File | How it was made | Details |
|---|---|---|
| `cny-1.ai` | `make-artwork.jsx`, run in Adobe Illustrator 2026 (30.8.1) via COM | 750×500 vector artwork drawn only from native shapes; top-level layers `Background` and `Motif` (groups `Sun`, `House`). No text, no placed images. SHA-256 `9e676b44a5575464e1b497594253a971bd478584c79ad123bdb843f85aaddd25` |
| `fade-in.ffx` | `make-preset.jsx`, run in Adobe After Effects 2026 (26.5x89) with `Layer.savePreset()` | Opacity 0→100 (0–0.6 s) and position slide 40 px for a 640×360 solid. SHA-256 `8cbd407e4ee9426681a672c84d8e1117247636564640dfb2e8bccd8c3dc6a8f8` |
| `icon.svg` (repo root) | hand-authored SVG, original composition | 64×64: rounded dark tile, gradient "play" triangle on a curve, timeline bar and dot. SHA-256 `d98b97826e9c0f2279b25ed62bc629b0bbdf28ffc20bbb78479f671507b17dad` |

Generator scripts (also MIT): `make-artwork.jsx`, `make-preset.jsx`.

Notes:

- `cny-1.ai` is split by `ae_split_layers` (device tests) and imported as a two-layer comp by
  `test/live-tools.mjs` (the source comp name is derived from the filename, hence the name kept).
- `fade-in.ffx` is applied to two layers by `test/live-tools.mjs` via `ae_apply_preset`.
- Regenerate on Windows with Illustrator / After Effects installed; the scripts use the same
  local file APIs as the test suite. The `.ffx` format is tied to the AE version that wrote it
  (26.5x89); regenerate it with your local AE if you test on another major version.
