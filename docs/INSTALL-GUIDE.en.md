# dsh-ae-studio v0.38.1 — Installation Guide (English)

For **first-time DSH plugin users on Windows with no development experience**.

You only need a browser, DSH and After Effects (Illustrator is optional). **You do not need to install Git, Node.js or Python, and you do not need to write code or use a command line.** The PowerShell commands in this guide are only for copy-and-paste file checksum verification.

- Project: <https://github.com/WuTong0103/dsh-ae-studio>
- Version covered by this guide: **v0.38.1** (Release asset `dsh-ae-studio-0.38.1.tgz`)
- Release page: <https://github.com/WuTong0103/dsh-ae-studio/releases/tag/v0.38.1>
- Chinese version: [INSTALL-GUIDE.zh.md](INSTALL-GUIDE.zh.md)
- Latest online version (GitHub): <https://github.com/WuTong0103/dsh-ae-studio/blob/main/docs/INSTALL-GUIDE.en.md>

> **Important**: the v0.38.1 Release package was built before this guide was written and **does not contain** `docs/INSTALL-GUIDE.zh.md` or `docs/INSTALL-GUIDE.en.md`. This guide is provided by the GitHub repository's `main` branch documentation; after downloading the old package, keep using this page on the GitHub website (the latest README on the project home page also links to it). You only need to see `package.json` and `index.js` directly inside the package folder to install as described in section 3; the tutorial files do not need to be in the package.

> DSH may show its interface in English or Chinese. Button positions vary slightly between DSH versions; look for the button with the same name.

---

## 1. Before you begin

### 1.1 Checklist

| Item | Requirement | Notes |
|---|---|---|
| Operating system | Windows 10 or Windows 11 (64-bit) | The plugin drives `AfterFX.exe` and uses the Windows scripting host. **macOS is not supported.** |
| DSH | **0.3.0-rc.1** is the version tested for v0.38.1 | `engines.dsh` in `package.json` allows `^0.2.0-rc.2 \|\| ^0.3.0-rc.1`; 0.2.x is inside the declared range but was not re-tested for this release |
| Adobe After Effects | **2026 (26.5x89 zh_CN)** is the tested version | Earlier 2024 / 2025 versions were not re-tested for this release; prefer 2026 |
| Adobe Illustrator | **Optional**; 2026 (30.8.1) tested | Only the object-level splitting tool `ae_split_layers` needs it; the other 71 tools do not |
| Network | Needed to download the package | Local AE features do not need the internet |

**You do not need to install**: Node.js, npm, Git or Python. The plugin's host dependencies (`@deepseek-ai/dsh-tools` and `@deepseek-ai/schemastery`) are **provided by the DSH installation** and are not included in the plugin package.

> About Node.js: `package.json` declares `engines.node >= 22.12.0` for **developers running the test suite from source**. Regular users following this guide do not need Node.js.

### 1.2 Check your DSH version

1. Start DSH and open a session.
2. Ask: `What DSH runtime version are you running?`
3. This release was tested on **0.3.0-rc.1**. The declared range is `^0.2.0-rc.2 || ^0.3.0-rc.1`:
   - DSH older than `0.2.0-rc.2`, or `0.4.0` and newer: the plugin is refused by version checking. Upgrade DSH or use a supported DSH.
   - `0.2.x` is inside the declared range but was not re-tested for v0.38.1. If you hit trouble there, compare with 0.3.0-rc.1.
4. Do not edit the plugin's `package.json` version range to "get around" the check; problems after that cannot be supported.

### 1.3 Check your After Effects version

1. Start Adobe After Effects from the Start menu or desktop.
2. Open **Help → About After Effects** and confirm it is **2026** (tested: 26.5x89 zh_CN).
3. Make sure AE reaches its editing workspace without stopping on a sign-in, licensing or serial-number prompt. Resolve such prompts inside AE first.
4. If several AE versions are installed, the plugin prefers the highest version; keeping only 2026 installed is simplest.

### 1.4 Illustrator (optional; only for splitting)

- If you do not need object-level splitting: **you do not need Illustrator**. The other 71 tools work with DSH and AE alone.
- For "split every graphic object in an Illustrator file into its own layer" (`ae_split_layers`), install **Adobe Illustrator 2026 (tested: 30.8.1)** and launch it manually once.
- The first Illustrator call may take 30–60 seconds to cold-start. A short pause is normal.

### 1.5 Allow AE scripts to write files and access the network

Without this setting some tools can appear to succeed while producing no files.

1. Open After Effects.
2. Open **Edit → Preferences → Scripting & Expressions**.
3. Tick **Allow Scripts to Write Files and Access Network**.
4. Click **OK**.
5. If AE was already running, **close and reopen AE** so the preference takes effect.

### 1.6 Runtime and who provides what

- You do not need Git / Node.js / Python. Having these is enough to start: DSH, AE 2026 (or an older version you are willing to try), optionally Illustrator 2026.
- The plugin declares two **peerDependencies**:
  - `@deepseek-ai/dsh-tools` (range `^0.1.0-rc.6 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.3.0-rc.1`)
  - `@deepseek-ai/schemastery` (range `^3.18.1 || ^3.18.5-alpha.1`)
  Both are marked optional, are **provided by the DSH installation** and are **not distributed in the plugin package**. The DSH 0.3.0-rc.1 used for verification provided `dsh-tools` 0.3.0-rc.3 and `schemastery` 3.20.1; see [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
- The plugin keeps connection state, logs and `.aep` backups under `%USERPROFILE%\.dsh-ae\` (for example `C:\Users\<you>\.dsh-ae\`). You do not create this; it is created at first start.

---

## 2. Download the plugin

### 2.1 Recommended: download v0.38.1 from GitHub Releases

1. Open <https://github.com/WuTong0103/dsh-ae-studio>.
2. Click **Releases** on the right side (or near the top), then click **v0.38.1**. Direct link: <https://github.com/WuTong0103/dsh-ae-studio/releases/tag/v0.38.1>.
3. Scroll to **Assets** and download both files into the same folder (for example `Downloads`):
   - **`dsh-ae-studio-0.38.1.tgz`** — the plugin package, **213,394 bytes**;
   - **`dsh-ae-studio-0.38.1.tgz.sha256`** — the checksum file, which should contain the hash below.
4. Do not use "Source code (zip)" / "Source code (tar.gz)" as the install package — those are source snapshots (see 2.4).

### 2.2 Verify the SHA-256 (recommended; uses built-in Windows PowerShell)

SHA-256 is a file "fingerprint": changing one byte changes the whole fingerprint. A match means the download is complete and unmodified.

**Using Windows' built-in PowerShell:**

1. Press **Win**, type `PowerShell`, and open **Windows PowerShell** (no administrator rights needed).
2. Copy the following two lines, paste them into the window and press Enter (if your files are somewhere else, change the first line):

   ```powershell
   cd "$env:USERPROFILE\Downloads"
   Get-FileHash .\dsh-ae-studio-0.38.1.tgz -Algorithm SHA256
   ```

3. The **Hash** value printed must equal (upper/lower case does not matter):

   ```text
   E486B3DA4D3C1DC3D0BD0E36F161BDE9A76FF99349BA14CBFEC81EF1F85910CD
   ```

4. You can also open the downloaded `.sha256` file in Notepad — it contains the same hash and file name.
5. **If it does not match, do not install.** Delete the downloaded file and download it again from the Release page. If it still differs, stop and ask in GitHub Issues.

> If you already have 7-Zip: right-click `dsh-ae-studio-0.38.1.tgz` → **7-Zip → CRC SHA → SHA-256** shows the same hash.

### 2.3 Extract the `.tgz`

Windows File Explorer usually cannot open `.tgz` directly. Use one of these:

**Option A: 7-Zip (graphical, recommended)**

1. Download and install 7-Zip from <https://www.7-zip.org/> if it is not already installed.
2. Right-click `dsh-ae-studio-0.38.1.tgz` → **7-Zip → Extract Here**. This produces a `.tar` file (for example `dsh-ae-studio-0.38.1.tar`).
3. Right-click that `.tar` file → **7-Zip → Extract Here**. This time you get a folder named **`package`**.
4. Rename `package` to **`dsh-ae-studio-0.38.1`** (easier to recognise versions; the folder name does not affect functionality).

**Option B: the built-in `tar` command**

In PowerShell (adjust the folder if needed):

```powershell
cd "$env:USERPROFILE\Downloads"
tar -xf .\dsh-ae-studio-0.38.1.tgz
```

A `package` folder appears; again, consider renaming it to `dsh-ae-studio-0.38.1`.

After extraction you should see (see the full structure in section 3):

```text
dsh-ae-studio-0.38.1\package.json
dsh-ae-studio-0.38.1\index.js
```

### 2.4 Alternative: download a source ZIP from GitHub

If you really cannot extract `.tgz`, use a source ZIP:

1. On the project home page click the green **Code** button → **Download ZIP** to get `dsh-ae-studio-main.zip`.
   - Alternatively, on the v0.38.1 Release page click **Source code (zip)** below Assets; that is the source at the v0.38.1 tag.
2. Right-click the ZIP → **Extract All**. You get a folder (from the home page it is usually called `dsh-ae-studio-main`; the Release source ZIP name includes the version).
3. Open that folder and confirm `package.json`, `index.js`, `lib` etc. are directly inside — then add this folder in DSH exactly as in 2.1.

**Note**: Code → Download ZIP follows the latest `main` code (it may be newer than v0.38.1) and has no Release SHA-256. To install exactly v0.38.1 and verify the hash, use the Release package in 2.1.

### 2.5 Which should regular users choose?

| Option | Best for | SHA-256 available | Notes |
|---|---|---|---|
| **Release `dsh-ae-studio-0.38.1.tgz`** (recommended) | everyone | Yes | Official release; this guide is written for it |
| Release page → Source code (zip) | if `.tgz` extraction is difficult | No | Source at the v0.38.1 tag |
| Home page Code → Download ZIP | experienced users wanting the latest code | No | May be newer than v0.38.1 (`main`) |

---

## 3. Install the plugin in DSH

### 3.1 The correct folder layout

The folder you select in DSH must **directly contain** `package.json`. After extraction it looks like:

```text
dsh-ae-studio-0.38.1\              ← select THIS level in the folder picker
├─ package.json                     ← key: it is at the top level
├─ index.js
├─ cordis.patch.yml
├─ lib\
├─ skills\
├─ locale\
├─ docs\
│  ├─ DETAIL.md
│  ├─ TOOLS.md
│  ├─ PLUGIN-BRIEF.md
│  ├─ releases\                     (v0.38.0 / v0.38.1 release notes)
│  ├─ release-audit\                (release audit reports)
│  └─ ...
├─ scripts\
├─ README.md
├─ README.en.md
├─ INSTALL.md
├─ CHANGELOG.md
├─ PROVENANCE.md
├─ THIRD-PARTY-NOTICES.md
├─ LICENSE
└─ icon.svg
```

In other words: when you open the folder you selected, you should see `package.json` and `index.js` right there, plus folders such as `lib` and `skills`. **The v0.38.1 Release package does not contain `INSTALL-GUIDE.zh.md` / `INSTALL-GUIDE.en.md`** — they are documentation added on GitHub after the release. This does not affect installation; all that matters is that `package.json` is at the top level.

### 3.2 Steps

1. Open **DSH**.
2. Click **Plugins**.
3. Click **Add plugin**.
4. In the folder picker, go to where you extracted the package (for example `Downloads`), then **select the `dsh-ae-studio-0.38.1` folder itself** (or `dsh-ae-studio-main` from a source ZIP).
   - Check that the picker shows that folder — not `lib`, not `docs`, and not a parent folder that only contains `package`.
5. Confirm the selection and wait for DSH to finish installing.
6. In the plugin list the display name may be **After Effects 工作室** (Chinese UI) or **After Effects studio**; its package name is `dsh-ae-studio`. They are the same plugin.
7. **Open a new DSH session** — old sessions do not pick up new tools. Most likely the first verification works right away; if not, close and reopen DSH and create another new session.

> Advanced users can also ask a DSH agent to call the `plugin_manager` tool with `action: "install_bundle"` and `target: "<absolute path to that folder>"`. Regular users should just use Plugins → Add plugin.

### 3.3 Common folder mistakes

| Wrong folder | Why it is wrong |
|---|---|
| `Downloads\dsh-ae-studio-0.38.1\` (which only contains a `package` folder) | `package.json` is one level deeper. Select the inner `package` (or the renamed `dsh-ae-studio-0.38.1`) |
| `...\package\lib`, `...\package\docs`, `...\package\skills` | A subfolder; `package.json` is not there |
| `dsh-ae-studio-0.38.1.tgz` itself | That is an archive; extract it into a folder first |
| `Downloads\`, Desktop, `C:\` | An ordinary parent folder outside the plugin |
| `...\dsh-ae-studio-main\dsh-ae-studio-main\` | Your unzip tool added another same-named level — go down one more until you see `package.json` |

If you pick the wrong folder, DSH normally reports a missing package manifest / not a plugin. Go back to Plugins, remove the failed or wrong entry, click **Add plugin** again and choose the correct level.

---

## 4. AE configuration and connection check

If you already did section 1.5, skip to 4.2.

### 4.1 Allow AE scripts to write files and access the network

1. Open After Effects.
2. **Edit → Preferences → Scripting & Expressions**.
3. Tick **Allow Scripts to Write Files and Access Network**, click **OK**.
4. Close and reopen AE. If this is off, previews, backups and other files may appear to succeed but never appear.

### 4.2 Make sure AE starts normally

1. Start After Effects once manually from the desktop or Start menu.
2. If you reach the welcome screen / new project window, the installation itself is fine.
3. If you have a project open with unsaved changes, **save your work first**; the plugin may act on the currently open AE.
4. AE may be open or closed at this point — the plugin can connect to or start either.

### 4.3 Check whether the bridge is connected

The "bridge" is the file-based channel between the DSH plugin and AE. You can see its state in tool results:

- Right after installing, before starting AE, `ae_status` showing `available: false` and `bridge.alive: false` is normal.
- After `ae_launch` (section 5) and another `ae_status`, you should see **`available: true`** and **`bridge.alive: true`**.
- The first `ae_launch` can take 30–90 seconds while AE starts and the bootstrap is injected.

---

## 5. First launch and verification

Everything below is typed **as a sentence in the DSH chat**; DSH then calls the tool for you. You do not type commands in a terminal.

### 5.1 Open a new DSH session

Click **New session** after installation. Sessions created before the install keep the tool list from when they were opened.

### 5.2 Check for 72 `ae_*` tools

Send something like:

> Please list the `ae_*` tools you can currently call and tell me how many there are.

You should see **72**. If you see an old number (for example 70) or fewer than 72, see section 6.

### 5.3 Check the `ae-studio` skill

Send:

> Please list the available skills and confirm whether `ae-studio` is among them.

You should see the `ae-studio` skill; it teaches DSH how to split layers, handle audio and verify delivery.

### 5.4 Call `ae_status`

Send:

> Please call the `ae_status` tool and tell me the version and bridge fields.

Look for:

- `plugin.version` should be **`0.38.1`**;
- `runtime.version` is the After Effects installation found (should be 2026 / 26.5x89);
- before launching, `available: false` and `bridge.alive: false` are normal.

### 5.5 Call `ae_launch`

Send:

> Please call the `ae_launch` tool to start After Effects and connect the bridge. Call it once and wait for the result.

The first attempt may take **30–90 seconds**. If AE is already open without a bridge, the plugin injects into the running AE instead of restarting it. Do not edit AE manually while this runs.

If AE shows a **"Crash Recovery"** dialog, choose **Continue** — **not Safe Mode**, which disables scripts and prevents the bridge from starting.

### 5.6 Confirm `bridge.alive = true`

After `ae_launch` returns, send again:

> Please call `ae_status` again and confirm the values of `available` and `bridge.alive`.

You should see `available: true`, `bridge.alive: true` (other fields such as pid and bridgeDir may be present) and `plugin.version` still `0.38.1`. Those two `true` values mean the plugin is now driving AE.

### 5.7 Do a safe basic test

First **save any project you are working on**, then send this block:

```text
Please run a minimal smoke test with `ae-studio` in a temporary comp only:
1) Create a comp named `AEStudioTest`, 640×360, 2 seconds, 25 fps;
2) Add one solid layer and one line of text;
3) Use `ae_preview` to export one frame to `临时\ae-studio-test.png` and tell me the result and file path;
4) Delete the temporary comp when done, do not save, and do not modify any of my existing projects.
```

Success looks like: DSH reports a generated preview, and you can see a picture with text at `临时\ae-studio-test.png` inside the DSH workspace (you can also ask DSH to show it). If it errors, paste the error back into the chat for DSH to look at, or see section 6.

When you are done testing:

> Please call `ae_quit` with `save` set to `false` to close the test AE.

---

## 6. Troubleshooting

First keep the **full error text** and the `ae_status` output in the conversation. Most problems are one of these.

### 6.1 The plugin does not appear in Plugins

- In DSH it may be listed as **After Effects studio** (Chinese UI: After Effects 工作室), not `dsh-ae-studio`. Look for that name first.
- Confirm you completed **Plugins → Add plugin** with a folder that contains `package.json` (see 3.1).
- Quit and reopen DSH, or at least open a new session, and look again.
- If your DSH version is outside the supported range (1.2), the plugin is refused. Upgrade DSH and try again.
- Still missing: keep any DSH startup message/screenshot and ask in the project Issues.

### 6.2 The tool count is wrong (not 72)

- **You must open a new session.** An existing session keeps the tool list from when it started; do this after every upgrade or reinstall.
- Check `ae_status` → `plugin.version`. If it is not 0.38.1, an old version or old folder is still loaded.
- Check Plugins for two copies of `dsh-ae-studio` — remove extras, keep one, and open a new session.
- If you see around 70 tools, check that DSH is inside the `engines.dsh` range and loaded the plugin properly (ask DSH to inspect plugin status).

### 6.3 After Effects will not start

- Open AE 2026 manually first; make sure it starts. Handle any sign-in, licence or serial prompt in AE itself.
- Make sure AE is fully installed. If it is in a non-standard location, auto-detection may miss it. Ask DSH to call `ae_status` and check whether `runtime` is null; if so, give the assistant the full path to `AfterFX.exe` and ask it to set the `aeExecutable` setting.
- If AE crashed or was force-killed last time, choose **Continue** on restart, not Safe Mode.
- Do not click `ae_launch` repeatedly; the first start may take 30–90 seconds — wait for it to return.

### 6.4 Bridge connection fails (`bridge.alive` stays false)

- `available: false` right after installation (before any `ae_launch`) is normal, not a fault.
- Call `ae_launch`, wait for it to return, then call `ae_status` once more; the first start is slow.
- Check whether the AE window is waiting on a dialog (script error, sign-in, crash recovery, save confirmation). These block the bridge and need a human to dismiss them. `ae_rescue` can save your project; do not force-kill AE.
- To restart: call `ae_quit` from DSH (`save: false`, or save first), then `ae_launch` again.
- If several DSH windows use AE at once, only the owning session can operate it. Close extra windows, or ask DSH to call `ae_launch` with `takeover: true`.
- Still failing: ask DSH to call `ae_logs` (recent entries only) and paste the error text.

### 6.5 Script permission does not seem to work

- Reopen **Edit → Preferences → Scripting & Expressions**, confirm **Allow Scripts to Write Files and Access Network** is ticked, click OK, then **restart AE**.
- Typical symptom: `ae_preview` or `ae_save` returns success but no file appears.
- If the connection still looks stale after changing the setting: `ae_quit` → `ae_launch` → `ae_status`.

### 6.6 Wrong plugin folder

- Typical error: "no package.json", "not a valid package" or similar. Compare with 3.1: the folder you select must directly contain `package.json` and `index.js`.
- Remove that entry in Plugins, click **Add plugin** again and choose the right level.
- `.tgz` needs two extraction steps (`.tgz` → `.tar` → `package`); selecting after only one step, or selecting the outer folder, is wrong.

### 6.7 DSH version incompatibility

- v0.38.1's `engines.dsh` is `^0.2.0-rc.2 || ^0.3.0-rc.1`. Too-old DSH or 0.4.0+ will skip/refuse the plugin as incompatible.
- Upgrade DSH to **0.3.0-rc.1** (tested) or a supported 0.3.x; 0.2.x is in the declared range but was not re-tested for this release.
- **Do not edit `package.json` version fields or `engines` to bypass the check** — compatibility and licence judgements would no longer mean anything.

### 6.8 Illustrator-dependent features are unavailable

- Only `ae_split_layers` (object-level splitting) needs Illustrator; the other 71 tools keep working.
- Confirm **Adobe Illustrator 2026** (tested: 30.8.1) is installed and can be opened manually once.
- The first Illustrator call may take 30–60 seconds; do not click repeatedly.
- Illustrator sign-in/licence/save dialogs also block. Dismiss them and try again.
- If DSH cannot find Illustrator, send the error to your assistant; `DSH_AI_ROOT` may need setting or an update. You can also use the other tools that do not need Illustrator in the meantime.

---

## 7. Uninstall, backup, upgrade and roll back

### 7.1 Uninstall the plugin

**Using the UI:**

1. Open DSH → **Plugins**.
2. Find **After Effects studio** / **dsh-ae-studio**.
3. Click **Remove / Uninstall** for that entry, confirm, then open a new session.

If there is no remove button, tell DSH in the chat:

> Please call the `plugin_manager` tool with `action` set to `remove_bundle` and `target` set to `dsh-ae-studio`.

Uninstalling only stops DSH loading the plugin. It does **not** automatically delete:

- the downloaded/extracted plugin folder (delete it manually if no longer needed);
- `%USERPROFILE%\.dsh-ae\` (logs, bridge state, `.aep` backups).

If you are sure you no longer need any data, type `%USERPROFILE%\.dsh-ae` into File Explorer's address bar, check there are no project backups you want to keep, then delete that folder manually. **Do not delete your own AE project files just to "uninstall cleanly".**

### 7.2 Back up your settings

- If you never changed any setting: the defaults need no backup; just upgrade.
- If you changed settings (for example `aeExecutable` or `stateDir` in the DSH configuration file): keep a copy of that configuration.
- Plugin data lives in `%USERPROFILE%\.dsh-ae\` (or your chosen `stateDir`). To keep backups: close DSH and AE, then copy the whole folder somewhere safe (another disk, a USB drive).
- Your existing `.aep` projects stay where they are and are unaffected by plugin upgrades; save them as usual before upgrading.

### 7.3 Upgrade to a new version

1. Download the new `.tgz` and `.sha256` from GitHub Releases.
2. Verify its SHA-256 as in 2.2, extract it to a **new** folder (do not overwrite the old folder) as in 2.3, and note the new version.
3. Open DSH → **Plugins** → **remove** the old `dsh-ae-studio` first.
4. Click **Add plugin** → select the folder extracted from the **new** version (with `package.json` directly inside).
5. **Open a new DSH session** (old sessions keep their old tool list).
6. Tell DSH: "Please call `ae_status` and confirm `plugin.version` is the new version." Then `ae_launch` → `ae_status` → confirm `bridge.alive: true`.
7. Once confirmed, you can delete the old folder so it is not chosen by mistake later.

> If AE was open before upgrading: the first `ae_launch` with the new version regenerates the bootstrap and the old poller becomes inert; save any unsaved project first.

### 7.4 Avoid leftovers from old versions

- Do not copy new files over the old folder currently in use; extract into a **new** folder and install that.
- Do not keep two copies of `dsh-ae-studio` installed: remove the old one, then add the new one.
- After every upgrade/reinstall open a **new session** — an old session remembers the old tool count.
- Verify `plugin.version` from `ae_status`, not the folder name.
- After confirming the new version works, delete the old extracted folder so you cannot pick it by mistake.

### 7.5 Roll back to an earlier version

1. On GitHub **Releases** (<https://github.com/WuTong0103/dsh-ae-studio/releases>), find the version you want, for example v0.38.0.
2. Download that Release's `.tgz` and `.sha256` (v0.38.0's package SHA-256 is `e776fce62cfe761cfc42dc8d75590505f4fe52aca8609942df02756ff8dd6d7f`).
3. Verify its hash and extract it to a separate folder (for example `dsh-ae-studio-0.38.0`).
4. DSH → Plugins → remove the current `dsh-ae-studio` → Add plugin → choose the old version's folder.
5. Open a new session; `ae_status` → `plugin.version` should show the old version, and you will need to `ae_launch` again.
6. `.aep` projects saved with the newer version usually still open with the old plugin; but if the old version lacks newer settings/features you may see errors. Keep a backup first.

---

## 8. Getting help

- Report problems: <https://github.com/WuTong0103/dsh-ae-studio/issues>
- Please include:
  1. DSH runtime version (for example 0.3.0-rc.1);
  2. After Effects / Illustrator version and UI language (Help → About);
  3. Plugin version (`ae_status` → `plugin.version`, should be `0.38.1`);
  4. The full error text or a screenshot;
  5. What you did (which file you installed, which folder you picked).
- **Do not** post passwords, API keys, tokens or other sensitive contents of DSH configuration files in an Issue.

---

## 9. Final checklist

- [ ] DSH is in the supported range (tested: 0.3.0-rc.1)
- [ ] AE 2026 starts normally; "Allow Scripts to Write Files and Access Network" is ticked and AE was restarted
- [ ] Downloaded `dsh-ae-studio-0.38.1.tgz` from Releases; SHA-256 is `e486b3da…f85910cd`
- [ ] The extracted folder has `package.json` **at its top level** and was added via Plugins → Add plugin
- [ ] Opened a **new DSH session**
- [ ] See **72** `ae_*` tools and the `ae-studio` skill
- [ ] `ae_status` → `plugin.version` is `0.38.1`
- [ ] After `ae_launch`, `ae_status` shows `available: true` and `bridge.alive: true`
- [ ] The minimal smoke test produced a preview image
