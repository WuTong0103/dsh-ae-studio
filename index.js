// ============================================================================
// dsh-ae-studio — DeepSeek Harness ↔ Adobe After Effects
// ----------------------------------------------------------------------------
// One bridge per session workspace, driven through a file inbox/outbox that an
// ExtendScript bootstrap polls inside AE (app.scheduleTask). No CEP panel, no
// ZXP install: the plugin launches AE itself with `AfterFX.exe -r bootstrap.jsx`
// and then talks to the running instance.
//
// Tools: ae_status ae_launch ae_run_jsx ae_inspect ae_apply ae_dry_run ae_save
//        ae_open ae_import ae_fonts ae_probe_media ae_check_outlines ae_check_text
//        ae_template ae_transition ae_parallax ae_preview ae_contact_sheet
//        ae_diff_frames ae_audio_markers ae_render ae_render_batch ae_export_formats
//        ae_backup ae_undo ae_quit ae_rescue ae_collect ae_preflight ae_verify
//        ae_templates ae_subtitles ae_reformat ae_logs ae_effects
//        ae_apply_preset ae_expression_preset ae_text_box ae_trim_paths
//        ae_speed_ramp ae_organize ae_explode ae_beat_map ae_mask_path
//        ae_keyframe_ops ae_expression_check ae_comp_check
//        ae_3d ae_text_animator ae_path ae_shape_operator ae_split_layers
//        ae_render_queue ae_footage_ops ae_project_ops
//        ae_time ae_markers ae_layer_ops ae_effect_ops ae_comp_ops ae_mogrt ae_batch ae_text_style ae_checkpoint ae_find_audio ae_find_image ae_audio_wav ae_layer_map ae_find_file
// Skill: ae-studio (ES3 cookbook, property paths, workflow)
//
// 2026-12-06: Host side recovered from an earlier DSH session (write/edit replay).
// The AE-side lib/ae-bootstrap.jsx is the newer runtime artefact; see
// PROVENANCE.md for how this file was recovered and what 0.5–0.8 added.
// ============================================================================
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { scanIllustrator } from './lib/ai-outline-check.js'
import { classifyError, logEvent, readEvents } from './lib/ae-events.js'
import { splitArtworkLayers } from './lib/illustrator-run.js'
import { decodePng, diffPixels, encodePng } from './lib/png-diff.js'
import { detectPeaks } from './lib/wav-peaks.js'

import { defineTool } from '@deepseek-ai/dsh-tools'
import Schema from '@deepseek-ai/schemastery'

import {
  claimOwner,
  ensureBridgeDirs,
  injectBootstrap,
  isBridgeAlive,
  killBridge,
  launchBridge,
  probeBridge,
  pruneBridgeQueues,
  readHeartbeat,
  readOwner,
  readSession,
  resolveAeRuntime,
  sendCommand,
  setStateDir,
  statePaths,
  tailLog,
  updateSession,
  writeBootstrap,
} from './lib/ae-bridge.js'

export const name = 'ae-studio'
export const inject = ['tools', 'skills']

// Set by createTools so shared helpers (command/reviveBridge) can reach config.
let activeConfig = null

// After a modal-dialog error, stop auto-reviving for a while: injecting into a
// blocked AE only stacks another error dialog on top of the modal one.
let modalBlockedUntil = 0
const MODAL_PATTERN = /模式对话框|模态对话框|modal dialog|等待回应|无法运行脚本/iu

export const Config = Schema.object({
  aeExecutable: Schema.string().default(''),
  stateDir: Schema.string().default(''),
  pollMs: Schema.number().default(100),
  timeoutMs: Schema.number().default(120000),
  launchTimeoutMs: Schema.number().default(240000),
  renderTimeoutMs: Schema.number().default(1800000),
  maxOutputChars: Schema.number().default(20000),
  restrictToWorkspace: Schema.boolean().default(true),
  registerSkill: Schema.boolean().default(true),
  backupOnApply: Schema.boolean().default(true),
  backupKeep: Schema.number().default(30),
})

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const SKILL_ROOT = join(PACKAGE_ROOT, 'skills', 'ae-studio')
// Reported by ae_status: a stale host module is invisible otherwise (the AE-side
// JSX is re-read on every call, the host code is not reloaded until a restart).
const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version ?? null
  } catch {
    return null
  }
})()

const renderJson = (value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]

function clip(text, max) {
  const value = String(text ?? '')
  return value.length <= max ? value : `${value.slice(0, max)}\n… (${value.length - max} chars truncated)`
}

// Renderers stream one line per frame; the interesting part is the tail.
function clipTail(text, max) {
  const value = String(text ?? '')
  return value.length <= max ? value : `… (${value.length - max} chars omitted)\n${value.slice(-max)}`
}

// Translate the mistakes a model makes in ExtendScript into the next action.
function errorHint(message) {
  const text = String(message ?? '')
  const hints = [
    [/JSON (is not defined|未定义)/iu, 'ExtendScript 是 ES3，没有 JSON 对象：不要写 JSON.stringify/parse，用 ae_inspect 读结构或直接在 JSX 里拼字符串。'],
    [/\.(map|filter|forEach|reduce) is not a function/iu, 'ExtendScript 是 ES3，没有数组迭代方法：改用 for 循环。'],
    [/is not a function/iu, '调用的方法不存在：先 ae_inspect 看清对象类型（CompItem / AVLayer / Property），再调用对应 API。'],
    [/property not found/iu, '属性路径错了：先用 ae_inspect target=layer 看树，再用 "Transform/Position" 这种 name 路径或 matchName。'],
    [/composition not found/iu, '合成名不对：ae_inspect target=project 拿合成清单，注意重名时用 id。'],
    [/layer not found/iu, '图层名不对：ae_inspect target=comp 拿图层清单（名字或 id 都可以）。'],
    [/no composition in project/iu, '当前工程没有合成：先 ae_apply 一个 {kind:"newComp"}。'],
    [/SyntaxError|语法错误|expected \)/iu, 'JSX 语法错误：脚本在 AE 里已中止，没有执行任何一行。ExtendScript 不支持箭头函数/模板字符串/let/const。'],
    [/timed out|heartbeat lost/iu, 'AE 可能正在执行长脚本或弹了模态框：看 ae_status 的 log tail，必要时手动处理 AE 窗口。'],
    [/模式对话框|modal dialog|等待回应/iu, 'AE 里有一个模态框在等回应（授权校验、崩溃修复、保存确认都可能），脚本引擎被它挡住：到 AE 窗口把框点掉，再重试本工具。'],
    [/已被禁用|未获授权|未授权|not licensed|licen[cs]e/iu, '这是 Adobe 授权校验失败，不是 AE 崩溃也不是插件：重新登录 Creative Cloud、确认订阅或用 Creative Cloud 修复安装后再试。'],
  ]
  for (const [pattern, hint] of hints) {
    if (pattern.test(text)) return `\n\n[hint] ${hint}`
  }
  return ''
}

// ---- workspace helpers ------------------------------------------------------
function sessionWorkspace(exec) {
  const cwd = exec?.agent?.session?.header?.cwd
  return resolve(typeof cwd === 'string' && cwd.trim() !== '' ? cwd : process.cwd())
}

/** Strip characters Windows forbids in file names; comp names may contain
 * "/" or ":" and would otherwise create stray directories. */
function sanitizeFilename(name) {
  const cleaned = String(name).replace(/[\\/:*?"<>|]/gu, '_').trim()
  return cleaned === '' ? 'comp' : cleaned
}

function isWithin(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && rel !== '..' && !isAbsolute(rel))
}

/** Structural equality for ae_verify: arrays element-wise, objects by the
 * expected keys, everything else strict. AE returns plain numbers/strings. */
function sameValue(actual, expected) {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return actual.length === expected.length && actual.every((value, index) => sameValue(value, expected[index]))
  }
  if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    return Object.keys(expected).every((key) => sameValue(actual[key], expected[key]))
  }
  return actual === expected
}

function resolveWorkspacePath(rawPath, exec, config, { mustExist = false, kind = 'path' } = {}) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') throw new Error(`${kind} must be a non-empty string`)
  const workspace = sessionWorkspace(exec)
  const target = resolve(isAbsolute(rawPath) ? rawPath : join(workspace, rawPath))
  if (config.restrictToWorkspace && !isWithin(workspace, target)) {
    throw new Error(`${kind} must stay inside the dsh session workspace: ${workspace}`)
  }
  if (mustExist) {
    const info = existsSync(target) ? statSync(target) : null
    if (info === null) throw new Error(`${kind} does not exist: ${target}`)
    if (!info.isFile()) throw new Error(`${kind} must be a regular file: ${target}`)
  }
  return target
}

/** AE pops a modal dialog when a file's bytes do not match its extension, which
 * wedges the bridge. Check the signature before the import op leaves the host. */
function assertMediaMagic(file) {
  const ext = extname(file).toLowerCase()
  const magic = {
    '.png': [[0x89, 0x50, 0x4e, 0x47]],
    '.jpg': [[0xff, 0xd8, 0xff]],
    '.jpeg': [[0xff, 0xd8, 0xff]],
    '.gif': [Array.from(Buffer.from('GIF8'))],
    '.psd': [Array.from(Buffer.from('8BPS'))],
    '.tif': [[0x49, 0x49, 0x2a, 0x00], [0x4d, 0x4d, 0x00, 0x2a]],
    '.tiff': [[0x49, 0x49, 0x2a, 0x00], [0x4d, 0x4d, 0x00, 0x2a]],
    '.ai': [Array.from(Buffer.from('%PDF')), Array.from(Buffer.from('%!PS'))],
    '.eps': [Array.from(Buffer.from('%PDF')), Array.from(Buffer.from('%!PS')), [0xc5, 0xd0, 0xd3, 0xc6]],
  }
  const signatures = magic[ext]
  if (!signatures) return
  const fd = openSync(file, 'r')
  const head = Buffer.alloc(8)
  try {
    readSync(fd, head, 0, 8, 0)
  } finally {
    closeSync(fd)
  }
  const ok = signatures.some((sig) => sig.every((byte, index) => head[index] === byte))
  if (!ok) {
    throw new Error(`import: ${basename(file)} has extension ${ext} but its bytes are not ${ext.slice(1).toUpperCase()} — AE would show a modal dialog, fix or re-export the file first`)
  }
}
/** Resolve workspace-relative asset paths in every op; shared by ae_apply and
 * ae_dry_run so the dry run validates exactly what the real call will send. */
function normalizeApplyOps(ops, exec, config) {
  return ops.map((op) => {
    if (!op || typeof op !== 'object') return op
    const out = { ...op }
    if (out.kind === 'import' && !(typeof out.path === 'string' && out.path !== '') && !(typeof out.folder === 'string' && out.folder !== '')) {
      throw new Error('import op needs path (single file) or folder (batch import)')
    }
    if (typeof out.path === 'string' && out.path !== '') {
      out.path = resolveWorkspacePath(out.path, exec, config, { kind: 'asset' })
      if (out.kind === 'import' || out.kind === 'footage') {
        assertMediaMagic(out.path)
      }
    }
    return out
  })
}

function assertWritableTarget(target, allowOverwrite, kind = 'path') {
  if (existsSync(target) && !allowOverwrite) {
    throw new Error(`${kind} already exists: ${target} (pass allow_overwrite=true to replace it)`)
  }
  mkdirSync(dirname(target), { recursive: true })
}

const DEFAULT_MEDIA_EXTENSIONS = ['.ai', '.eps', '.psd', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.tga', '.mp4', '.mov', '.wav', '.mp3', '.aif']

function normalizeExtensions(value, fallback) {
  const source = Array.isArray(value) && value.length > 0 ? value : fallback
  return source.map((entry) => String(entry).toLowerCase().replace(/^([^.])/u, '.$1'))
}

/** Resolve `path` or `folder` (+recursive) into a sorted list of workspace files. */
function collectWorkspaceFiles(args, exec, config, extensions) {
  const hasPath = typeof args.path === 'string' && args.path !== ''
  const hasFolder = typeof args.folder === 'string' && args.folder !== ''
  if (hasPath === hasFolder) throw new Error('pass exactly one of path or folder')
  if (hasPath) {
    return [resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'asset' })]
  }
  const root = resolveWorkspacePath(args.folder, exec, config, { kind: 'folder' })
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`folder does not exist: ${root}`)
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      const info = statSync(full)
      if (info.isDirectory()) {
        if (args.recursive === true) walk(full)
        continue
      }
      if (extensions.includes(extname(full).toLowerCase())) files.push(full)
    }
  }
  walk(root)
  files.sort((a, b) => a.localeCompare(b))
  return files
}

function timestamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

/** Backups are named `YYYYMMDD-HHmmss-<note>-<project>.aep`; the prefix is the
 * only trustworthy time source because a copied .aep keeps its old mtime. */
function backupStamp(name) {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/u.exec(name)
  if (!match) return 0
  return new Date(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Number(match[4]), Number(match[5]), Number(match[6]),
  ).getTime()
}

// ---- bridge helpers ---------------------------------------------------------
function bridgeFor(workspace) {
  ensureBridgeDirs(workspace)
  return workspace
}

async function ensureBridge(workspace, config, { force = false, timeoutMs } = {}) {
  const probe = probeBridge(workspace)
  // A fresh heartbeat can outlive the AE process by a few seconds after quit,
  // so confirm with a real ping before reusing the session.
  if (!force && isBridgeAlive(workspace) && probe.processRunning) {
    try {
      const pong = await sendCommand(workspace, 'ping', {}, { timeoutMs: 4000 })
      if (pong?.ok === true) {
        return { reused: true, pid: probe.session?.pid ?? null, heartbeat: probe.heartbeat, session: probe.session }
      }
    } catch {
      /* fall through to a fresh launch */
    }
  }
  const launched = await launchBridge({
    workspace,
    config,
    timeoutMs: timeoutMs ?? config.launchTimeoutMs,
    pollMs: config.pollMs,
  })
  return { reused: false, ...launched }
}

/** The open .aep: from the session cache, else asked from AE and cached. */
async function resolveProjectFile(workspace) {
  const session = readSession(workspace)
  if (session?.projectFile && existsSync(session.projectFile)) return session.projectFile
  if (!isBridgeAlive(workspace)) return null
  try {
    const status = await sendCommand(workspace, 'status', {}, { timeoutMs: 10000 })
    // The bridge reports { project: { version, project: { file, ... } } }.
    const data = status?.data ?? {}
    const file = data?.project?.project?.file ?? data?.project?.file ?? null
    if (file) updateSession(workspace, { projectFile: file })
    return file
  } catch {
    return null
  }
}

/** Keep only the newest `keep` backups (0 or less keeps everything). */
function pruneBackups(workspace, keep) {
  const limit = Math.floor(Number(keep))
  if (!Number.isFinite(limit) || limit <= 0) return 0
  const dir = statePaths(workspace).backups
  let names = []
  try {
    names = readdirSync(dir).filter((name) => /\.aep$/iu.test(name))
  } catch {
    return 0
  }
  if (names.length <= limit) return 0
  const ordered = names
    .map((name) => ({ name, at: backupStamp(name) }))
    .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))
  let removed = 0
  for (const entry of ordered.slice(limit)) {
    try {
      rmSync(join(dir, entry.name), { force: true })
      removed += 1
    } catch {
      /* a locked backup is retried on the next call */
    }
  }
  return removed
}

/** Copy the open .aep before a mutation; unsaved projects are reported, not guessed. */
function backupProject(workspace, projectFile, note, dirty = false) {
  if (!projectFile || !existsSync(projectFile)) {
    return { backedUp: false, reason: 'project is not saved to a .aep yet; save it first to enable backups' }
  }
  const dir = statePaths(workspace).backups
  mkdirSync(dir, { recursive: true })
  const suffix = dirty ? '-dirty' : ''
  const target = join(dir, `${timestamp()}-${note || 'backup'}${suffix}-${projectFile.split(/[\\/]/u).pop()}`)
  copyFileSync(projectFile, target)
  pruneBackups(workspace, activeConfig?.backupKeep ?? 30)
  const result = { backedUp: true, path: target, bytes: statSync(target).size, dirty: dirty === true }
  if (dirty) {
    result.note = 'backup reflects the last saved state; unsaved edits are NOT included (call ae_save first for an exact snapshot)'
  }
  return result
}

/** Live project state (fresh status round-trip): the AE window may show a
 * different project than session.json recorded, so backups and renders must
 * not trust the cache. */
async function projectState(workspace) {
  if (!isBridgeAlive(workspace)) return { file: null, modified: false }
  try {
    const status = await sendCommand(workspace, 'status', {}, { timeoutMs: 10000 })
    const data = status?.data ?? {}
    const proj = data?.project?.project ?? data?.project ?? {}
    const file = proj.file ?? null
    if (file) updateSession(workspace, { projectFile: file })
    return { file, modified: proj.modified === true }
  } catch {
    return { file: null, modified: false }
  }
}

function aeStatusSummary(workspace) {
  const probe = probeBridge(workspace)
  const heartbeat = readHeartbeat(workspace)
  return {
    alive: probe.alive,
    heartbeatAgeMs: probe.ageMs,
    version: heartbeat?.version ?? null,
    pid: probe.session?.pid ?? null,
    processRunning: probe.processRunning,
    bridgeDir: probe.root,
    bootstrap: probe.bootstrap,
  }
}

/** Last resort: the poller may be wedged by a modal dialog, but a fresh `-r`
 *  injection still runs. Save the open project (and optionally quit AE) with a
 *  one-shot script so hours of work are not lost to a stuck dialog. */
async function rescueProject(workspace, config, { path, quit = true } = {}) {
  const runtime = resolveAeRuntime(config, workspace)
  if (!runtime?.afterfx) throw new Error('After Effects executable not found (set aeExecutable)')
  const paths = ensureBridgeDirs(workspace)
  const scriptPath = join(paths.root, 'rescue.jsx')
  const resultPath = join(paths.root, 'rescue-result.txt')
  try {
    rmSync(resultPath, { force: true })
  } catch {
    /* ignore */
  }
  const target = path
  const source = `(function () {
    var out = new File(${JSON.stringify(resultPath.replace(/\\/gu, '/'))});
    out.encoding = "UTF-8";
    out.open("w");
    var saved = false;
    var bytes = 0;
    var failure = "";
    try {
        var file = new File(${JSON.stringify(target.replace(/\\/gu, '/'))});
        if (file.exists) { file.remove(); }
        app.project.save(file);
        var check = new File(${JSON.stringify(target.replace(/\\/gu, '/'))});
        saved = check.exists;
        bytes = check.exists ? check.length : 0;
    } catch (error) {
        failure = error.toString() + " line " + (error.line || "?");
    }
    out.writeln("saved=" + saved);
    out.writeln("bytes=" + bytes);
    out.writeln("error=" + failure);
    out.close();
    if (${quit === true ? 'true' : 'false'}) {
        try { app.quit(); } catch (ignored) {}
    }
})();
`
  writeFileSync(scriptPath, source, 'utf8')
  const injection = injectBootstrap(runtime.afterfx, scriptPath)
  const started = Date.now()
  while (Date.now() - started < 45000) {
    if (existsSync(resultPath)) {
      const text = readFileSync(resultPath, 'utf8')
      const savedMatch = /saved=(true|false)/u.exec(text)
      const errorMatch = /error=(.*)/u.exec(text)
      // The file appears before it is complete: wait for the "saved=" line
      // instead of failing on a half-written result.
      if (!savedMatch) {
        await new Promise((done) => setTimeout(done, 300))
        continue
      }
      const bytesMatch = /bytes=(\d+)/u.exec(text)
      const saved = savedMatch[1] === 'true'
      const failure = errorMatch?.[1]?.trim() || null
      if (!saved) {
        throw new Error(
          `rescue did not save the project${failure ? `: ${failure}` : ''}.` +
            ` Injection: exit ${injection.code}${injection.stderr ? `, stderr ${injection.stderr.slice(0, 300)}` : ''}`,
        )
      }
      return {
        saved: true,
        path: target,
        bytes: bytesMatch ? Number(bytesMatch[1]) : null,
        quitRequested: quit === true,
        injectionExit: injection.code,
        note: 'Project saved through a one-shot injection; the poller can be blocked while this still works.',
      }
    }
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(
    'rescue injection produced no result within 45s. AE may be showing a dialog that blocks even injected scripts — ' +
      'dismiss it, or save/close AE by hand. ' +
      `Injection exit ${injection.code}.`,
  )
}

/** Re-inject the bootstrap when AE is alive but its poller stopped (dead
 *  generation, wedged modal dismissed, script engine restarted). */
async function reviveBridge(workspace, config) {
  const probe = probeBridge(workspace)
  if (!probe.processRunning) return false
  const runtime = resolveAeRuntime(config, workspace)
  const session = readSession(workspace)
  if (!runtime?.afterfx || !session?.session) return false
  try {
    writeBootstrap(workspace, { session: session.session, pollMs: config.pollMs })
    injectBootstrap(runtime.afterfx, join(statePaths(workspace).bridge, 'bootstrap.jsx'))
  } catch {
    return false
  }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (isBridgeAlive(workspace)) return true
    await new Promise((done) => setTimeout(done, 500))
  }
  return false
}

async function command(workspace, op, payload, timeoutMs, config) {
  const cfg = config ?? activeConfig
  try {
    if (!isBridgeAlive(workspace) && cfg && Date.now() > modalBlockedUntil) {
      await reviveBridge(workspace, cfg)
    }
    return await sendCommand(workspace, op, payload, { timeoutMs })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (MODAL_PATTERN.test(message)) {
      modalBlockedUntil = Date.now() + 60000
      throw new Error(
        `${message}\n\n[hint] AE 里有一个模态对话框在等回应（授权/崩溃修复/保存确认/脚本报错都可能），` +
          '脚本引擎被它挡住。请到 AE 窗口把框点掉；如果框已经看不见但错误还在，用 ae_rescue 抢救工程后重启 AE。',
      )
    }
    // One retry after a heartbeat loss: the poller may have been superseded or
    // killed by a dialog that has since been dismissed.
    if (cfg && Date.now() > modalBlockedUntil && /heartbeat lost|not running/iu.test(message)) {
      if (await reviveBridge(workspace, cfg)) {
        try {
          return await sendCommand(workspace, op, payload, { timeoutMs })
        } catch (retryError) {
          const retryMessage = retryError instanceof Error ? retryError.message : String(retryError)
          throw new Error(`${retryMessage}${errorHint(retryMessage)}`)
        }
      }
    }
    throw new Error(`${message}${errorHint(message)}`)
  }
}

function decodeOutput(buffer) {
  // aerender/AE print localized text in the system code page (GBK on zh_CN),
  // while most tools print UTF-8. Try UTF-8 first, fall back to GBK.
  const utf8 = buffer.toString('utf8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    return new TextDecoder('gbk').decode(buffer)
  } catch {
    return utf8
  }
}

function runProcess(file, args, { timeoutMs = 60000, cwd = process.cwd(), env = process.env } = {}) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn(file, args, { cwd, env, windowsHide: true })
    const outChunks = []
    const errChunks = []
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, Math.max(1000, timeoutMs))
    child.stdout?.on('data', (chunk) => outChunks.push(chunk))
    child.stderr?.on('data', (chunk) => errChunks.push(chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      done({ code: null, stdout: decodeOutput(Buffer.concat(outChunks)), stderr: `${decodeOutput(Buffer.concat(errChunks))}${error.message}`, timedOut, durationMs: Date.now() - started })
    })
    child.on('close', (codeValue) => {
      clearTimeout(timer)
      done({ code: codeValue, stdout: decodeOutput(Buffer.concat(outChunks)), stderr: decodeOutput(Buffer.concat(errChunks)), timedOut, durationMs: Date.now() - started })
    })
  })
}

// ---- skills -----------------------------------------------------------------
function readSkillDefinition(path) {
  const raw = readFileSync(path, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/u.exec(raw)
  if (match === null) throw new Error(`ae-studio: invalid skill frontmatter at ${path}`)
  const nameMatch = /^name:\s*(.+)$/mu.exec(match[1])
  const descriptionMatch = /^description:\s*(.+)$/mu.exec(match[1])
  if (nameMatch === null || descriptionMatch === null) {
    throw new Error(`ae-studio: skill requires name and description at ${path}`)
  }
  return { name: nameMatch[1].trim(), description: descriptionMatch[1].trim(), content: match[2].trim() }
}

function registerSkills(ctx, config) {
  if (!config.registerSkill) return
  const definition = readSkillDefinition(join(SKILL_ROOT, 'SKILL.md'))
  ctx.skills.register({
    ...definition,
    source: 'bundled',
    provider: 'dsh-ae-studio',
    resourceBase: { kind: 'directory', path: SKILL_ROOT },
  })
}

// ---- tool factory -----------------------------------------------------------
function createTools(config) {
  activeConfig = config
  const tools = []

  // ---------------------------------------------------------------- ae_status
  tools.push(defineTool({
    name: 'ae_status',
    description: 'Check the After Effects ↔ DSH bridge: whether the bridge heartbeat is fresh, AE version, the open project, its compositions, and whether the AE executable was found. Call this first.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          available: { type: 'boolean', required: true },
          bridge: { type: 'json', required: true },
          runtime: { type: 'json', required: true },
          project: { type: 'json', required: true },
          hint: { type: 'string', required: true },
          workspaceRoot: { type: 'string', required: true },
          stateRoot: { type: 'string', required: true },
          owner: { type: 'json', required: true },
          backups: { type: 'json', required: true },
          plugin: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const probe = probeBridge(workspace)
      const runtime = resolveAeRuntime(config, workspace)
      let project = null
      if (probe.alive) {
        try {
          const status = await sendCommand(workspace, 'status', {}, { timeoutMs: 15000 })
          project = status.ok ? status.data : { error: status.error }
        } catch (error) {
          project = { error: String(error) }
        }
      }
      const hint = probe.alive
        ? 'Bridge is live; AE can be driven now.'
        : probe.processRunning
          ? `AE process ${probe.session?.pid} is running but the bridge stopped answering (heartbeat ${probe.ageMs} ms old). Close that AE window and call ae_launch, or inspect the log tail.`
          : runtime
            ? 'AE is not bridged right now. Call ae_launch to start a bridged instance.'
            : 'After Effects executable not found. Set aeExecutable in the plugin config.'
      const paths = statePaths(workspace)
      const owner = readOwner(workspace)
      let backupCount = 0
      let backupBytes = 0
      try {
        for (const name of readdirSync(paths.backups)) {
          if (!/\.aep$/iu.test(name)) continue
          backupCount += 1
          backupBytes += statSync(join(paths.backups, name)).size
        }
      } catch {
        /* no backups yet */
      }
      return {
        available: probe.alive,
        bridge: { ...aeStatusSummary(workspace), logTail: probe.alive ? null : clip(tailLog(workspace, 1200), 1200) },
        runtime: runtime
          ? { afterfx: runtime.afterfx, aerender: runtime.aerender, version: runtime.version, source: runtime.source }
          : { afterfx: null, aerender: null, version: null, source: 'missing' },
        project,
        hint,
        workspaceRoot: workspace,
        stateRoot: paths.root,
        owner: owner
          ? {
              session: owner.session,
              isYou: owner.session === callerSession(exec),
              ageSeconds: Math.round((Date.now() - Number(owner.at ?? 0)) / 1000),
              cwd: owner.cwd ?? null,
            }
          : null,
        backups: { folder: paths.backups, count: backupCount, bytes: backupBytes },
        plugin: { version: PACKAGE_VERSION, packageRoot: PACKAGE_ROOT },
      }
    },
  }))

  // ------------------------------------------------------------------ ae_logs
  tools.push(defineTool({
    name: 'ae_logs',
    description: 'Read recent tool events from the local event log (tool, ok, duration, error code) without opening the free-form bridge log. Use it to see what failed and why.',
    parameters: {
      limit: { type: 'integer', description: 'Max events; defaults to 20.' },
      tool: { type: 'string', description: 'Only events from this tool name.' },
      failures_only: { type: 'boolean', description: 'Only failed calls. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer', required: true },
          events: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const events = readEvents(statePaths(workspace).root, {
        limit: Number(args.limit ?? 20),
        tool: args.tool ?? null,
        failuresOnly: args.failures_only === true,
      })
      return { count: events.length, events }
    },
  }))

  // ---------------------------------------------------------------- ae_launch
  tools.push(defineTool({
    name: 'ae_launch',
    description: 'Ensure a bridged After Effects session: reuse a live bridge; otherwise start AfterFX.exe, then inject the ExtendScript bootstrap into that running instance (a cold start with -r would quit AE after the script). AE stays open so later tools can drive it. One AE serves every session through one shared bridge; another live session holding it must be taken over explicitly. First start can take 30-90s; a crash-recovery dialog or safe mode blocks scripting until it is dismissed.',
    parameters: {
      force: { type: 'boolean', description: 'Relaunch even when a bridge is already alive. Defaults to false.' },
      takeover: { type: 'boolean', description: 'Take the shared bridge from another DSH session. Defaults to false.' },
      timeout_ms: { type: 'integer', description: 'Milliseconds to wait for the bridge; defaults to launchTimeoutMs (240s).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          launched: { type: 'boolean', required: true },
          reused: { type: 'boolean', required: true },
          pid: { type: 'json', required: true },
          version: { type: 'json', required: true },
          bridgeDir: { type: 'string', required: true },
          bootstrap: { type: 'string', required: true },
          note: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const result = await ensureBridge(workspace, config, { force: args.force === true, timeoutMs: args.timeout_ms })
      const heartbeat = readHeartbeat(workspace)
      return {
        launched: !result.reused,
        reused: result.reused === true,
        pid: result.pid ?? null,
        version: heartbeat?.version ?? null,
        bridgeDir: statePaths(workspace).bridge,
        bootstrap: join(statePaths(workspace).bridge, 'bootstrap.jsx'),
        note: result.reused
          ? 'Reused the running AE bridge.'
          : 'Launched After Effects with the bridge bootstrap; it stays open and polls for commands.',
      }
    },
  }))

  // -------------------------------------------------------------- ae_run_jsx
  tools.push(defineTool({
    name: 'ae_run_jsx',
    description: 'Run ExtendScript (ES3) inside the running After Effects and return its result plus timing. The last expression value is returned; arguments are available as $dshArgs. No JSON object exists in ES3. Prefer ae_apply for routine edits; use this for anything the structured ops do not cover.',
    parameters: {
      code: { type: 'string', description: 'ExtendScript source. The value of the last expression is returned (JSON-safe values only).' },
      file: { type: 'string', description: 'Workspace path to a .jsx file to run with $.evalFile instead of inline code; the script may publish a result in $dshResult.' },
      args: { type: 'json', description: 'Object exposed to the script as $dshArgs.' },
      kit: { type: 'boolean', description: 'Evaluate lib/scene-kit.jsx first, exposing helpers (kitText, kitSolid, kitKey, kitStagger, kitNest, kitParent, kitFit, …) so scripts do not rebuild the same boilerplate. Defaults to false.' },
      timeout_ms: { type: 'integer', description: 'Milliseconds; defaults to timeoutMs (120s).' },
      backup: { type: 'boolean', description: 'Copy the current .aep into the shared backups folder before running. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          result: { type: 'json', required: true },
          error: { type: 'json', required: true },
          durationMs: { type: 'integer', required: true },
          backup: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (typeof args.code !== 'string' && typeof args.file !== 'string') {
        throw new Error('pass code or file')
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const scriptFile = typeof args.file === 'string' && args.file !== ''
        ? resolveWorkspacePath(args.file, exec, config, { mustExist: true, kind: 'script' })
        : null
      const status = probeBridge(workspace)
      const kitFile = join(PACKAGE_ROOT, 'lib', 'scene-kit.jsx').replace(/\\/gu, '/')
      let code = args.code
      let file = scriptFile
      if (args.kit === true) {
        if (scriptFile) {
          const inline = String(scriptFile).replace(/\\/gu, '/')
          code = `$.evalFile("${kitFile}");\n$.evalFile("${inline}");\n$dshResult;`
          file = null
        } else {
          code = `$.evalFile("${kitFile}");\n${code ?? ''}`
        }
      }
      const backup = args.backup === true
        ? backupProject(workspace, (await resolveProjectFile(workspace)) ?? status.session?.projectFile ?? null, 'run-jsx')
        : { backedUp: false }
      const response = await command(workspace, 'eval', {
        code: file ? undefined : code,
        file,
        args: args.args ?? {},
      }, args.timeout_ms ?? config.timeoutMs)
      return {
        ok: response.ok === true,
        result: response.data ?? null,
        error: response.error ?? null,
        durationMs: response.durationMs ?? 0,
        backup,
      }
    },
  }))

  // --------------------------------------------------------------- ae_inspect
  tools.push(defineTool({
    name: 'ae_inspect',
    description: 'Read the AE project structure as JSON: project items, a composition with its layers, or one layer with its property tree (values, keyframe counts, expressions). Read before writing; never guess property paths.',
    parameters: {
      target: { type: 'string', enum: ['project', 'comp', 'layer'], description: 'Defaults to comp.' },
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      layer: { type: 'string', description: 'target=layer: layer name or id.' },
      depth: { type: 'integer', description: 'target=comp/layer: property tree depth; defaults to 1 for comp, 2 for layer.' },
      limit: { type: 'integer', description: 'Max layers to list; defaults to 80.' },
      include_styles: { type: 'boolean', description: 'target=layer: include the huge Layer Styles / Material Options / Audio subtrees. Defaults to false (skipped).' },
      max_nodes: { type: 'integer', description: 'target=layer: node cap for the property tree; defaults to 250.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          target: { type: 'string', required: true },
          data: { type: 'json', required: true },
          error: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'inspect', {
        target: args.target ?? 'comp',
        comp: args.comp ?? null,
        layer: args.layer ?? null,
        depth: args.depth ?? null,
        limit: args.limit ?? 80,
        includeStyles: args.include_styles === true,
        maxNodes: args.max_nodes ?? 250,
      }, config.timeoutMs)
      return {
        ok: response.ok === true,
        target: args.target ?? 'comp',
        data: response.data ?? null,
        error: response.error ?? null,
      }
    },
  }))

  // ----------------------------------------------------------------- ae_apply
  tools.push(defineTool({
    name: 'ae_apply',
    description: 'Apply structured, undo-grouped edits to the AE project. Kinds: newComp, solid, text, shape, import, footage, set, keyframes, expression, effect, rename, parent, compSettings, marker, null, mask, precomp, textAnimator, trackMatte, camera, light, audio, delete. Property paths use "/" over display names, e.g. "Transform/Position" or matchNames like "ADBE Position". Each op reports ok/error separately.',
    parameters: {
      ops: { type: 'json', required: true, description: 'Array of op objects; each needs a "kind".' },
      stop_on_error: { type: 'boolean', description: 'Stop at the first failing op. Defaults to false (report all).' },
      backup: { type: 'boolean', description: 'Copy the current .aep into the shared backups folder first. Defaults to backupOnApply.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          applied: { type: 'json', required: true },
          failed: { type: 'json', required: true },
          backup: { type: 'json', required: true },
          durationMs: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const ops = Array.isArray(args.ops) ? args.ops : null
      if (ops === null || ops.length === 0) throw new Error('ops must be a non-empty array')
      const normalized = normalizeApplyOps(ops, exec, config)
      const wantBackup = args.backup === undefined ? config.backupOnApply : args.backup === true
      const live = wantBackup ? await projectState(workspace) : { file: null, modified: false }
      const backup = wantBackup
        ? backupProject(workspace, live.file, 'apply', live.modified)
        : { backedUp: false }
      const response = await command(workspace, 'apply', {
        ops: normalized,
        stopOnError: args.stop_on_error === true,
      }, config.timeoutMs)
      const data = response.data ?? {}
      return {
        ok: response.ok === true && (data.failed ?? 0) === 0,
        applied: data.ops ?? [],
        failed: data.failed ?? null,
        backup,
        durationMs: response.durationMs ?? 0,
      }
    },
  }))

  // ------------------------------------------------------------------ ae_save
  tools.push(defineTool({
    name: 'ae_save',
    description: 'Save the open After Effects project to a .aep inside the workspace (Save As). Refuses to overwrite unless allow_overwrite=true. This is the editable deliverable.',
    parameters: {
      path: { type: 'string', required: true, description: 'Target .aep path (workspace-relative or absolute inside the workspace).' },
      allow_overwrite: { type: 'boolean', description: 'Allow replacing an existing .aep. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          saved: { type: 'boolean', required: true },
          path: { type: 'string', required: true },
          bytes: { type: 'json', required: true },
          note: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!/\.aep$/iu.test(args.path)) throw new Error('path must end with .aep')
      const target = resolveWorkspacePath(args.path, exec, config, { kind: 'output_path' })
      assertWritableTarget(target, args.allow_overwrite === true, 'output_path')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'save', { path: target, overwrite: true }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'save failed')
      const savedPath = response.data?.path ?? target
      updateSession(workspace, { projectFile: savedPath })
      return {
        saved: true,
        path: savedPath,
        bytes: response.data?.bytes ?? null,
        note: 'Saved as a real .aep: comps, layers, keyframes and expressions stay editable in After Effects.',
      }
    },
  }))

  // ------------------------------------------------------------------ ae_open
  tools.push(defineTool({
    name: 'ae_open',
    description: 'Open an existing .aep file in the running After Effects and return its compositions.',
    parameters: {
      path: { type: 'string', required: true, description: '.aep path inside the workspace.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          opened: { type: 'boolean', required: true },
          path: { type: 'string', required: true },
          comps: { type: 'json', required: true },
          error: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!/\.aep$/iu.test(args.path)) throw new Error('path must end with .aep')
      const target = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'path' })
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'open', { path: target }, Math.max(config.timeoutMs, 180000))
      if (response.ok === true) updateSession(workspace, { projectFile: target })
      return {
        opened: response.ok === true,
        path: response.data?.path ?? target,
        comps: response.data?.comps ?? null,
        error: response.error ?? null,
      }
    },
  }))

  // --------------------------------------------------------------- ae_preview
  tools.push(defineTool({
    name: 'ae_preview',
    description: 'Render one frame of a composition to PNG inside the workspace (saveFrameToPng). Read the PNG back with read_image to check the result visually.',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      time: { type: 'number', description: 'Time in seconds; defaults to the current comp time.' },
      path: { type: 'string', description: 'Output PNG path; defaults to shots/ae-preview-<timestamp>.png in the workspace.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          path: { type: 'json', required: true },
          time: { type: 'json', required: true },
          bytes: { type: 'json', required: true },
          comp: { type: 'json', required: true },
          error: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      let target
      if (args.path) {
        target = resolveWorkspacePath(args.path, exec, config, { kind: 'output_path' })
      } else {
        let base = join(workspace, 'shots')
        try {
          const live = await projectState(workspace)
          if (live.file) base = join(dirname(live.file), '03_预览')
        } catch {
          /* no open project: keep the workspace shots folder */
        }
        target = join(base, `ae-preview-${timestamp()}.png`)
      }
      mkdirSync(dirname(target), { recursive: true })
      const response = await command(bridgeFor(workspace), 'preview', {
        comp: args.comp ?? null,
        time: args.time ?? null,
        path: target,
      }, Math.max(config.timeoutMs, 120000))
      return {
        ok: response.ok === true,
        path: response.data?.path ?? target,
        time: response.data?.time ?? null,
        bytes: response.data?.bytes ?? null,
        comp: response.data?.comp ?? null,
        error: response.error ?? null,
      }
    },
  }))

  // ---------------------------------------------------------------- ae_render
  tools.push(defineTool({
    name: 'ae_render',
    description: 'Render a composition to a file with aerender.exe (separate process, AE can stay open). Uses the project on disk: save first with ae_save. Returns exit code, duration and the tail of stdout/stderr.',
    parameters: {
      project: { type: 'string', description: 'Path to the .aep; defaults to the currently open project file.' },
      comp: { type: 'string', required: true, description: 'Composition name (aerender -comp).' },
      output: { type: 'string', required: true, description: 'Output file path (e.g. out.mp4 / out.mov / frame_###.png).' },
      allow_overwrite: { type: 'boolean', description: 'Allow replacing an existing output. Defaults to false.' },
      reuse: { type: 'boolean', description: 'Render inside the already-running AE (aerender -reuse) instead of launching a second instance. Fewer AE starts (fewer license checks) but AE and this bridge are blocked for the whole render, and the project open in AE is replaced by the one being rendered. Defaults to false.' },
      frame_start: { type: 'integer', description: 'First frame to render (aerender -s). Defaults to the comp start.' },
      frame_end: { type: 'integer', description: 'Last frame to render (aerender -e). Defaults to the comp end.' },
      om_template: { type: 'string', description: 'Output module template name (aerender -OMtemplate), e.g. "H.264" / "Lossless" / "ProRes 422".' },
      rs_template: { type: 'string', description: 'Render settings template name (aerender -RStemplate), e.g. "Best Settings".' },
      timeout_ms: { type: 'integer', description: 'Milliseconds; defaults to renderTimeoutMs (30 min).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          project: { type: 'string', required: true },
          comp: { type: 'string', required: true },
          output: { type: 'string', required: true },
          exitCode: { type: 'json', required: true },
          durationMs: { type: "integer", required: true },
          timedOut: { type: 'boolean', required: true },
          bytes: { type: 'json', required: true },
          stdout: { type: 'string', required: true },
          stderr: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const runtime = resolveAeRuntime(config, workspace)
      if (!runtime?.aerender) throw new Error('aerender.exe not found next to AfterFX.exe; set aeExecutable in the plugin config')
      const projectPath = args.project
        ? resolveWorkspacePath(args.project, exec, config, { mustExist: true, kind: 'project' })
        : (await projectState(workspace)).file
      if (!projectPath || !existsSync(projectPath)) {
        throw new Error('no saved .aep to render: call ae_save first, or pass project explicitly')
      }
      const output = resolveWorkspacePath(args.output, exec, config, { kind: 'output_path' })
      assertWritableTarget(output, args.allow_overwrite === true, 'output_path')
      const renderArgs = ['-project', projectPath, '-comp', args.comp, '-output', output]
      if (args.frame_start !== undefined && args.frame_start !== null) renderArgs.push('-s', String(args.frame_start))
      if (args.frame_end !== undefined && args.frame_end !== null) renderArgs.push('-e', String(args.frame_end))
      if (args.om_template) renderArgs.push('-OMtemplate', args.om_template)
      if (args.rs_template) renderArgs.push('-RStemplate', args.rs_template)
      if (args.reuse === true) renderArgs.push('-reuse')
      const result = await runProcess(runtime.aerender, renderArgs, {
        timeoutMs: args.timeout_ms ?? config.renderTimeoutMs,
        cwd: workspace,
      })
      const bytes = existsSync(output) ? statSync(output).size : null
      return {
        ok: result.code === 0 && bytes !== null,
        project: projectPath,
        comp: args.comp,
        output,
        exitCode: result.code,
        durationMs: result.durationMs,
        timedOut: result.timedOut === true,
        bytes,
        stdout: clipTail(result.stdout, config.maxOutputChars),
        stderr: clipTail(result.stderr, config.maxOutputChars),
      }
    },
  }))

  // ---------------------------------------------------------------- ae_backup
  tools.push(defineTool({
    name: 'ae_backup',
    description: 'Copy the currently open .aep into the shared backups folder (its path is ae_status.backups.folder), timestamped. Use before risky edits; ae_apply does this automatically when the project is saved.',
    parameters: {
      note: { type: 'string', description: 'Short label added to the backup file name.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          backedUp: { type: 'boolean', required: true },
          path: { type: 'json', required: true },
          bytes: { type: 'json', required: true },
          reason: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const projectPath = (await projectState(workspace)).file
      const result = backupProject(workspace, projectPath, args.note ?? 'manual')
      return {
        backedUp: result.backedUp === true,
        path: result.path ?? null,
        bytes: result.bytes ?? null,
        reason: result.reason ?? null,
      }
    },
  }))

  // ----------------------------------------------------------------- ae_undo
  tools.push(defineTool({
    name: 'ae_undo',
    description: 'Revert the last scripted edit by reopening the newest automatic backup of this project from the shared backups folder (ae_apply writes one per call). AE menu undo is not reliable from scripts, so this tool restores state instead. Unsaved changes since that backup are discarded.',
    parameters: {
      steps: { type: 'integer', description: 'Which backup to restore: 1 = newest (default), 2 = one before it, capped at 20.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          done: { type: 'boolean', required: true },
          path: { type: 'json', required: true },
          savedAt: { type: 'json', required: true },
          note: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const dir = statePaths(workspace).backups
      if (!existsSync(dir)) throw new Error(`no backup folder yet (${dir}): ae_apply creates one per call`)
      const files = readdirSync(dir)
        .filter((name) => /\.aep$/iu.test(name))
        .map((name) => ({ full: join(dir, name), name, at: backupStamp(name) }))
        // Copying a file preserves its mtime on NTFS, so every backup made from
        // the same .aep shares one mtime. The timestamp embedded in the file
        // name is the only reliable ordering.
        .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))
      // The backup folder is shared by every project now: only this project's
      // copies may be restored, otherwise undo would reopen someone else's work.
      const current = (await projectState(workspace)).file
      const currentName = current ? current.split(/[\\/]/u).pop().toLowerCase() : null
      const candidates = currentName ? files.filter((entry) => entry.name.toLowerCase().endsWith(`-${currentName}`)) : files
      const index = Math.max(1, Math.min(20, Number(args.steps ?? 1))) - 1
      const pick = candidates[index]
      if (!pick) {
        throw new Error(
          currentName
            ? `only ${candidates.length} backup(s) for ${currentName}; steps=${args.steps ?? 1} is out of range`
            : `only ${candidates.length} backup(s) available; steps=${args.steps ?? 1} is out of range`,
        )
      }
      const at = pick.at || statSync(pick.full).mtimeMs
      const response = await command(bridgeFor(workspace), 'open', { path: pick.full }, Math.max(config.timeoutMs, 180000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'restore failed')
      return {
        done: true,
        path: pick.full,
        savedAt: new Date(at).toISOString(),
        note: `Restored the backup from ${new Date(at).toLocaleString()}. The project is now open from that file; call ae_save to write it back to your deliverable path.`,
      }
    },
  }))

  // --------------------------------------------------------------- ae_collect
  tools.push(defineTool({
    name: 'ae_collect',
    description: 'Package the open .aep with its linked footage and a font list into one folder for handoff (the project must be saved first). Writes manifest.json with every source path, missing files and fonts used.',
    parameters: {
      path: { type: 'string', description: 'Target folder; defaults to deliverables/collect-<timestamp> inside the workspace.' },
      allow_overwrite: { type: 'boolean', description: 'Reuse an existing non-empty folder. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          collected: { type: 'boolean', required: true },
          folder: { type: 'string', required: true },
          project: { type: 'string', required: true },
          copied: { type: 'integer', required: true },
          missing: { type: 'json', required: true },
          fonts: { type: 'json', required: true },
          collectedAs: { type: 'json', required: true },
          manifest: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const assets = await command(workspace, 'assets', {}, config.timeoutMs)
      if (assets.ok !== true) throw new Error(assets.error?.message ?? 'could not read project assets')
      const info = assets.data ?? {}
      const projectFile = info.project
      if (!projectFile || !existsSync(projectFile)) {
        throw new Error('the open project is not saved yet: call ae_save first, then ae_collect')
      }
      const folder = args.path
        ? resolveWorkspacePath(args.path, exec, config, { kind: 'folder' })
        : join(workspace, 'deliverables', `collect-${timestamp()}`)
      if (existsSync(folder) && args.allow_overwrite !== true) {
        throw new Error(`folder already exists: ${folder} (pass allow_overwrite=true)`)
      }
      mkdirSync(folder, { recursive: true })
      const aepName = projectFile.split(/[\\/]/u).pop()
      copyFileSync(projectFile, join(folder, aepName))
      const footageDir = join(folder, 'footage')
      mkdirSync(footageDir, { recursive: true })
      const missing = []
      const collectedAs = []
      let copied = 0
      const usedNames = new Set()
      for (const item of info.footage ?? []) {
        // Solids are generated inside AE and have no source file; they are not
        // missing assets and must not land in the handoff manifest as such.
        if (item.kind === 'solid') continue
        if (!item.path || item.missing === true) {
          missing.push({ name: item.name, path: item.path ?? null })
          continue
        }
        let fileName = item.path.split(/[\\/]/u).pop()
        while (usedNames.has(fileName.toLowerCase())) fileName = `_${fileName}`
        usedNames.add(fileName.toLowerCase())
        copyFileSync(item.path, join(footageDir, fileName))
        collectedAs.push({ name: item.name, source: item.path, collectedAs: fileName })
        copied += 1
      }
      const manifest = {
        createdAt: new Date().toISOString(),
        project: projectFile,
        aep: aepName,
        comps: info.comps ?? [],
        folders: info.folders ?? [],
        fonts: info.fonts ?? [],
        footage: info.footage ?? [],
        collectedAs,
        missing,
        note: 'Footage is copied flat into footage/; relink by filename if the original paths move. Fonts are listed, not bundled.',
      }
      const manifestPath = join(folder, 'manifest.json')
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
      return {
        collected: true,
        folder,
        project: aepName,
        copied,
        missing,
        fonts: info.fonts ?? [],
        collectedAs,
        manifest: manifestPath,
      }
    },
  }))

  // ---------------------------------------------------------------- ae_rescue
  tools.push(defineTool({
    name: 'ae_rescue',
    description: 'Last-resort recovery when AE is wedged: a one-shot injected script saves the open project to a .aep (this works even while the command poller is blocked) and optionally quits AE. Use it when ae_save times out or AE reports a modal dialog that will not go away.',
    parameters: {
      path: { type: 'string', description: 'Where to save; defaults to the shared backups folder (rescue-<timestamp>.aep).' },
      quit: { type: 'boolean', description: 'Quit AE after saving. Defaults to true (a clean quit clears the wedged state).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          saved: { type: 'boolean', required: true },
          path: { type: 'json', required: true },
          bytes: { type: 'json', required: true },
          quitRequested: { type: 'boolean', required: true },
          injectionExit: { type: 'json', required: true },
          note: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const target = args.path
        ? resolveWorkspacePath(args.path, exec, activeConfig, { kind: 'output_path' })
        : join(statePaths(workspace).backups, `rescue-${timestamp()}.aep`)
      if (!/\.aep$/iu.test(target)) throw new Error('path must end with .aep')
      mkdirSync(dirname(target), { recursive: true })
      const result = await rescueProject(workspace, activeConfig, {
        path: target,
        quit: args.quit !== false,
      })
      // The rescue script writes straight into the backup folder; enforce the
      // same retention as ae_apply so repeated rescues cannot pile up .aep files.
      if (result?.saved !== false) pruneBackups(workspace, activeConfig?.backupKeep ?? 30)
      modalBlockedUntil = 0
      return { ...result, note: `${result.note} Saved to ${target}. Call ae_launch to start a fresh session.` }
    },
  }))

  // ------------------------------------------------------------------ ae_quit
  tools.push(defineTool({
    name: 'ae_quit',
    description: 'Quit the bridged After Effects. save=true saves the open project first. By default a stuck quit is REPORTED, not killed (killing leaves a crash marker that blocks the next launch); pass force=true to kill after the wait. The bridge stops; call ae_launch to start a new one.',
    parameters: {
      save: { type: 'boolean', description: 'Save the open project before quitting. Defaults to true.' },
      force: { type: 'boolean', description: 'Kill the process if it has not exited after the wait. Defaults to false.' },
      timeout_ms: { type: 'integer', description: 'How long to wait for a clean exit; defaults to 45000.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          quit: { type: 'boolean', required: true },
          killed: { type: 'boolean', required: true },
          pid: { type: 'json', required: true },
          note: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const probe = probeBridge(workspace)
      let quit = false
      try {
        const response = await sendCommand(workspace, 'quit', { save: args.save !== false }, { timeoutMs: 20000 })
        quit = response.ok === true
      } catch {
        quit = false
      }
      await new Promise((done) => setTimeout(done, 1500))
      // AE can take tens of seconds to flush and close on a big project; killing
      // it early leaves a crash marker, and the next launch opens the
      // "崩溃修复选项" dialog which blocks scripting until a human clicks 继续.
      const waitMs = Math.max(5000, Number(args.timeout_ms ?? 45000))
      const deadline = Date.now() + waitMs
      while (Date.now() < deadline && probeBridge(workspace).processRunning) {
        await new Promise((done) => setTimeout(done, 500))
      }
      const stillAlive = probeBridge(workspace)
      const stuck = stillAlive.processRunning === true
      const killed = stuck && args.force === true ? killBridge(workspace).killed : false
      return {
        quit,
        killed,
        pid: probe.session?.pid ?? null,
        note: !stuck
          ? quit
            ? 'AE was asked to quit itself and exited cleanly.'
            : 'AE was already gone.'
          : killed
            ? 'AE did not quit and force=true killed it. The next launch may show the crash-recovery dialog: choose 继续 (Continue), never safe mode.'
            : 'AE did not exit within the wait but is still running (not killed, so no crash marker). Close its window by hand, or call ae_quit with force=true.',
      }
    },
  }))

  // ---------------------------------------------------------------- ae_import
  tools.push(defineTool({
    name: 'ae_import',
    description: 'Import assets into the After Effects project. Layered .ai / .psd / .eps can be imported as a composition (as: "comp") so every source layer becomes an animatable AE layer; the default "footage" flattens them into one item. Accepts one file or a whole folder.',
    parameters: {
      path: { type: 'string', description: 'One file inside the workspace.' },
      folder: { type: 'string', description: 'Folder inside the workspace; imports every matching file (non-recursive unless recursive=true).' },
      as: { type: 'string', enum: ['footage', 'comp', 'comp_cropped'], description: 'How to interpret layered files. Defaults to footage.' },
      extensions: { type: 'array', description: 'Folder mode: extensions to include, e.g. [".ai", ".jpg"]. Defaults to common image/vector/audio/video types.' },
      recursive: { type: 'boolean', description: 'Folder mode: include subfolders. Defaults to false.' },
      sequence: { type: 'boolean', description: 'Import a numbered image sequence as one item.' },
      force_alphabetical: { type: 'boolean', description: 'Force alphabetical order for sequence import.' },
      name: { type: 'string', description: 'Rename the imported item (single-file mode only).' },
      folder_name: { type: 'string', description: 'AE bin to move the item(s) into; created when missing.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          count: { type: 'integer', required: true },
          imported: { type: 'json', required: true },
          failed: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const hasPath = typeof args.path === 'string' && args.path !== ''
      const workspace = bridgeFor(sessionWorkspace(exec))
      const as = args.as === 'comp' || args.as === 'comp_cropped' ? args.as : 'footage'
      const extensions = normalizeExtensions(args.extensions, DEFAULT_MEDIA_EXTENSIONS)
      const files = collectWorkspaceFiles(args, exec, config, extensions)
      if (files.length === 0) throw new Error(`no importable files found (extensions: ${extensions.join(' ')})`)

      const imported = []
      const failed = []
      for (const file of files) {
        try {
          const response = await command(workspace, 'import', {
            path: file,
            as,
            sequence: args.sequence === true,
            forceAlphabetical: args.force_alphabetical === true,
            name: hasPath ? args.name : undefined,
            folder: args.folder_name,
          }, config.timeoutMs)
          if (response.ok !== true) throw new Error(response.error?.message ?? 'import failed')
          imported.push({ path: file, ...(response.data ?? {}) })
        } catch (error) {
          failed.push({ path: file, error: error instanceof Error ? error.message : String(error) })
        }
      }
      return { ok: failed.length === 0, count: imported.length, imported, failed }
    },
  }))

  // ----------------------------------------------------------------- ae_fonts
  tools.push(defineTool({
    name: 'ae_fonts',
    description: 'List installed fonts (postScriptName / family / style), optionally filtered. Use it before setting text.font so a missing family is caught up front instead of falling back silently.',
    parameters: {
      query: { type: 'string', description: 'Case-insensitive filter over postScriptName, family and style, e.g. "hei" or "Source Han".' },
      limit: { type: 'integer', description: 'Max fonts to return; defaults to 80.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', required: true },
          count: { type: 'integer', required: true },
          fonts: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'fonts', {
        query: args.query ?? '',
        limit: args.limit ?? 80,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'font enumeration failed')
      const data = response.data ?? {}
      return { query: String(args.query ?? ''), count: Number(data.count ?? 0), fonts: data.fonts ?? [] }
    },
  }))

  // ------------------------------------------------------------ ae_probe_media
  tools.push(defineTool({
    name: 'ae_probe_media',
    description: 'Read real media facts before building: imports each file as footage for a moment (After Effects decodes it), reports width/height/duration/fps, then removes the item again. Adds the fit scale against a target frame and flags small/portrait assets.',
    parameters: {
      path: { type: 'string', description: 'One media file inside the workspace.' },
      folder: { type: 'string', description: 'Folder inside the workspace; probes every supported file.' },
      recursive: { type: 'boolean', description: 'Folder mode: include subfolders. Defaults to false.' },
      target_width: { type: 'integer', description: 'Target comp width for the fit scale; defaults to 1920.' },
      target_height: { type: 'integer', description: 'Target comp height for the fit scale; defaults to 1080.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer', required: true },
          files: { type: 'json', required: true },
          summary: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const files = collectWorkspaceFiles(args, exec, config, DEFAULT_MEDIA_EXTENSIONS)
      if (files.length === 0) throw new Error('no media files found')
      const targetWidth = Number(args.target_width ?? 1920)
      const targetHeight = Number(args.target_height ?? 1080)
      const response = await command(workspace, 'probe', { paths: files }, Math.max(config.timeoutMs, 300000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'media probe failed')
      const rows = (response.data?.files ?? []).map((row) => {
        const width = Number(row.width ?? 0)
        const height = Number(row.height ?? 0)
        const fit = width > 0 && height > 0 ? Math.min(targetWidth / width, targetHeight / height) : null
        const warnings = []
        if (fit !== null && fit * 100 > 120) warnings.push('upscales past 120% and will soften')
        if (height > width) warnings.push('portrait')
        if (Number(row.duration ?? 0) === 0) warnings.push('still image')
        return { ...row, fitScalePercent: fit === null ? null : Number((fit * 100).toFixed(2)), warnings }
      })
      const summary = {
        target: `${targetWidth}x${targetHeight}`,
        oversized: rows.filter((row) => Number(row.width ?? 0) > targetWidth || Number(row.height ?? 0) > targetHeight).length,
        portrait: rows.filter((row) => Number(row.height ?? 0) > Number(row.width ?? 0)).length,
        moving: rows.filter((row) => Number(row.duration ?? 0) > 0).length,
        failed: rows.filter((row) => row.ok !== true).length,
      }
      return { count: rows.length, files: rows, summary }
    },
  }))

  // --------------------------------------------------------- ae_check_outlines
  tools.push(defineTool({
    name: 'ae_check_outlines',
    description: 'Heuristic check whether .ai / .eps / .pdf artwork still contains live text (font resources plus text-drawing operators) instead of outlined paths. Runs on the files directly and does not open After Effects. Flagged files may lose or swap fonts on another machine.',
    parameters: {
      path: { type: 'string', description: 'One .ai/.eps/.pdf inside the workspace.' },
      folder: { type: 'string', description: 'Folder inside the workspace; checks every .ai/.eps/.pdf.' },
      recursive: { type: 'boolean', description: 'Folder mode: include subfolders. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer', required: true },
          liveText: { type: 'integer', required: true },
          files: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const files = collectWorkspaceFiles(args, exec, config, ['.ai', '.eps', '.pdf'])
      if (files.length === 0) throw new Error('no .ai/.eps/.pdf files found')
      const results = files.map((file) => {
        try {
          const scan = scanIllustrator(readFileSync(file))
          return { path: file, ...scan }
        } catch (error) {
          return { path: file, error: error instanceof Error ? error.message : String(error) }
        }
      })
      return { count: results.length, liveText: results.filter((row) => row.verdict === 'live-text-likely').length, files: results }
    },
  }))

  // --------------------------------------------------------- ae_split_layers
  tools.push(defineTool({
    name: 'ae_split_layers',
    description: 'Object-level split for .ai / .eps artwork: promotes every object to its own top-level Illustrator layer (stacking order preserved) and saves a copy, so ae_import {as:"comp"} yields one animatable AE layer per object. Drives the installed Illustrator through COM; the original file is never written. Offline — works without a bridged AE.',
    parameters: {
      path: { type: 'string', required: true, description: '.ai or .eps artwork inside the workspace.' },
      depth: { type: 'json', description: 'How deep to open groups: 1 = every top-level object (groups stay whole), 2 = also one group level, up to 5, or "leaves" for one layer per drawn path. Defaults to 1.' },
      max_layers: { type: 'integer', description: 'Refuse the split when it would create more layers than this (defaults to 200); lower depth or accept a heavy comp.' },
      outline_text: { type: 'boolean', description: 'Convert live text to outlines in the copy (prevents font substitution on another machine). Defaults to false.' },
      names: { type: 'array', description: 'Optional layer names in top-to-bottom order (same order as the returned layers). Shorter lists only rename the leading objects.' },
      output: { type: 'string', description: 'Destination .ai inside the workspace; defaults to <name>_split.ai next to the source.' },
      allow_overwrite: { type: 'boolean', description: 'Replace an existing output file. Defaults to false.' },
      into_project: { type: 'boolean', description: 'Also import the copy as a composition into the open AE project. Needs the bridge. Defaults to false.' },
      timeout_ms: { type: 'integer', description: 'Illustrator budget in milliseconds; defaults to 240000 (a cold start can take a minute).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          input: { type: 'string', required: true },
          output: { type: 'string', required: true },
          units: { type: 'integer', required: true },
          artboard: { type: 'json', required: true },
          layersBefore: { type: 'integer', required: true },
          layersAfter: { type: 'integer', required: true },
          textOutlined: { type: 'integer', required: true },
          textFound: { type: 'integer', required: true },
          warnings: { type: 'json', required: true },
          layers: { type: 'json', required: true },
          objects: { type: 'json', required: true },
          illustrator: { type: 'json', required: true },
          imported: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const input = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'asset' })
      const extension = extname(input).toLowerCase()
      if (extension !== '.ai' && extension !== '.eps') {
        throw new Error(`path must be an .ai or .eps file: ${input}`)
      }
      const requested = args.depth ?? 1
      const leaves = typeof requested === 'string' && /^leaves?$/iu.test(requested)
      const depth = leaves ? -1 : Math.floor(Number(requested))
      if (!leaves && (!Number.isFinite(depth) || depth < 1 || depth > 5)) {
        throw new Error('depth must be an integer between 1 and 5, or "leaves"')
      }
      const output = args.output
        ? resolveWorkspacePath(args.output, exec, config, { kind: 'output_path' })
        : join(dirname(input), `${basename(input, extension)}_split.ai`)
      if (extname(output).toLowerCase() !== '.ai') throw new Error('output must end with .ai')
      if (resolve(output) === resolve(input)) throw new Error('output must be a different file than path (the original is never written)')
      assertWritableTarget(output, args.allow_overwrite === true, 'output_path')
      const requestedNames = Array.isArray(args.names) ? args.names.map((value) => String(value)) : []
      const split = await splitArtworkLayers({
        input,
        output,
        depth,
        maxUnits: Math.max(1, Math.floor(Number(args.max_layers ?? 200))),
        names: requestedNames,
        outlineText: args.outline_text === true,
        workDir: join(statePaths(workspace).root, 'illustrator'),
        timeoutMs: Math.max(30000, Number(args.timeout_ms ?? 240000)),
      })
      let imported = null
      if (args.into_project === true) {
        assertOwnership(bridgeFor(workspace), callerSession(exec), {})
        const response = await command(workspace, 'import', { path: output, as: 'comp' }, config.timeoutMs)
        if (response.ok !== true) throw new Error(response.error?.message ?? 'import of the split artwork failed')
        imported = response.data ?? null
      }
      return {
        ok: true,
        input,
        output,
        units: split.units,
        artboard: split.artboard,
        layersBefore: split.layersBefore,
        layersAfter: split.layersAfter,
        textOutlined: split.textOutlined,
        textFound: split.textFound,
        warnings: split.warnings,
        layers: split.names.slice(0, 60),
        objects: split.names.slice(0, 60).map((name, index) => ({
          name,
          type: split.types[index] ?? null,
          box: split.boxes[index]
            ? {
                x: Math.round(split.boxes[index][0] * 10) / 10,
                y: Math.round(split.boxes[index][1] * 10) / 10,
                width: Math.round(split.boxes[index][2] * 10) / 10,
                height: Math.round(split.boxes[index][3] * 10) / 10,
              }
            : null,
        })),
        illustrator: { ...split.illustrator, wallMs: split.wallMs },
        imported,
      }
    },
  }))

  // ------------------------------------------------------------ ae_diff_frames
  tools.push(defineTool({
    name: 'ae_diff_frames',
    description: 'Compare two rendered PNGs pixel by pixel (pure JS, no AE needed): reports changed pixel count/percent, mean and max channel delta, a bounding box, and writes a highlight image. Use it after a change to prove what actually moved on screen.',
    parameters: {
      a: { type: 'string', required: true, description: 'Baseline PNG inside the workspace.' },
      b: { type: 'string', required: true, description: 'New PNG inside the workspace (same size as a).' },
      output: { type: 'string', description: 'Diff PNG path; defaults to 临时/diff-<timestamp>.png.' },
      threshold: { type: 'integer', description: 'Per-channel delta treated as a change, 0–255. Defaults to 8.' },
      allow_overwrite: { type: 'boolean', description: 'Replace an existing diff image. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          width: { type: 'integer', required: true },
          height: { type: 'integer', required: true },
          changedPixels: { type: 'integer', required: true },
          changedPercent: { type: 'number', required: true },
          meanDelta: { type: 'number', required: true },
          maxDelta: { type: 'integer', required: true },
          bbox: { type: 'json', required: true },
          output: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const left = resolveWorkspacePath(args.a, exec, config, { mustExist: true, kind: 'image' })
      const right = resolveWorkspacePath(args.b, exec, config, { mustExist: true, kind: 'image' })
      const output = args.output
        ? resolveWorkspacePath(args.output, exec, config, { kind: 'output_path' })
        : join(workspace, '临时', `diff-${Date.now()}.png`)
      assertWritableTarget(output, args.allow_overwrite === true, 'output_path')
      const threshold = Math.max(0, Math.min(255, Number(args.threshold ?? 8)))
      const result = diffPixels(decodePng(readFileSync(left)), decodePng(readFileSync(right)), { threshold })
      writeFileSync(output, encodePng(result.width, result.height, result.image))
      return {
        width: result.width,
        height: result.height,
        changedPixels: result.changedPixels,
        changedPercent: result.changedPercent,
        meanDelta: result.meanDelta,
        maxDelta: result.maxDelta,
        bbox: result.bbox,
        output,
      }
    },
  }))

  // -------------------------------------------------------------- ae_check_text
  tools.push(defineTool({
    name: 'ae_check_text',
    description: 'Legibility check for every text layer: font size relative to the frame plus WCAG contrast of the fill colour against the composition background. Flags text that is too small or too low-contrast to read.',
    parameters: {
      comp: { type: 'string', description: 'Only check this composition.' },
      min_contrast: { type: 'number', description: 'Warn below this contrast ratio; defaults to 3.' },
      min_size_ratio: { type: 'number', description: 'Warn below this fraction of the frame height; defaults to 0.02.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer', required: true },
          warnings: { type: 'integer', required: true },
          rows: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'textcheck', { comp: args.comp }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'text check failed')
      const minContrast = Number(args.min_contrast ?? 3)
      const minRatio = Number(args.min_size_ratio ?? 0.02)
      const rows = []
      for (const comp of response.data?.comps ?? []) {
        for (const layer of comp.layers ?? []) {
          const sizeRatio = comp.height > 0 ? Number((Number(layer.fontSize ?? 0) / comp.height).toFixed(4)) : 0
          const contrast = contrastRatio(layer.fillColor ?? [1, 1, 1], comp.bgColor ?? [0, 0, 0])
          const warnings = []
          if (sizeRatio < minRatio) warnings.push(`small: ${(sizeRatio * 100).toFixed(2)}% of frame height`)
          if (contrast < minContrast) warnings.push(`low contrast ${contrast}:1 against background`)
          else if (contrast < 4.5) warnings.push(`below WCAG AA (${contrast}:1)`)
          rows.push({
            comp: comp.comp,
            layer: layer.layer,
            text: layer.text,
            fontSize: layer.fontSize,
            sizeRatio,
            contrast,
            warnings,
          })
        }
      }
      return { count: rows.length, warnings: rows.filter((row) => row.warnings.length > 0).length, rows }
    },
  }))

  // ---------------------------------------------------------------- ae_template
  tools.push(defineTool({
    name: 'ae_template',
    description: 'Build a ready-to-animate scene from a built-in template (title / lower_third / end_card / logo_reveal): background, text, accent shape and eased entrance keyframes. Returns the new composition name.',
    parameters: {
      template: { type: 'string', enum: ['title', 'lower_third', 'end_card', 'logo_reveal'], description: 'Which template to build.' },
      name: { type: 'string', description: 'New composition name; defaults to <template>_<width>x<height>.' },
      title: { type: 'string', description: 'Headline text.' },
      subtitle: { type: 'string', description: 'Secondary text.' },
      width: { type: 'integer', description: 'Comp width; defaults to 1920.' },
      height: { type: 'integer', description: 'Comp height; defaults to 1080.' },
      duration: { type: 'number', description: 'Comp duration in seconds; defaults to 5.' },
      fps: { type: 'number', description: 'Frame rate; defaults to 25.' },
      accent: { type: 'array', description: 'Accent colour [r,g,b] 0..1.' },
      bg: { type: 'array', description: 'Background colour [r,g,b] 0..1.' },
      font: { type: 'string', description: 'PostScript font name for the headline.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          template: { type: 'string', required: true },
          applied: { type: 'integer', required: true },
          failed: { type: 'integer', required: true },
          backup: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.template) throw new Error('template is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const ops = templateOps(args.template, args)
      const backup = config.backupOnApply
        ? backupProject(workspace, await resolveProjectFile(workspace), 'template')
        : { backedUp: false }
      const response = await command(workspace, 'apply', { ops }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'template apply failed')
      const data = response.data ?? {}
      return {
        comp: String(args.name ?? `${args.template}_${args.width ?? 1920}x${args.height ?? 1080}`),
        template: args.template,
        applied: (data.ops ?? []).filter((op) => op.ok).length,
        failed: Number(data.failed ?? 0),
        backup,
      }
    },
  }))

  // ----------------------------------------------------------- ae_export_formats
  tools.push(defineTool({
    name: 'ae_export_formats',
    description: 'Reformat one composition into several aspect ratios and render each to its own file in one call. Saves the project first, because aerender renders the project on disk and the reformat comps must exist there.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Source composition name or id.' },
      formats: { type: 'array', required: true, description: 'Array of { width, height, mode?, name? }.' },
      folder: { type: 'string', description: 'Output folder inside the workspace; defaults to deliverables.' },
      timeout_ms: { type: 'integer', description: 'Per-render timeout; defaults to renderTimeoutMs.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          project: { type: 'string', required: true },
          failed: { type: 'integer', required: true },
          outputs: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.formats) || args.formats.length === 0) throw new Error('formats must be a non-empty array')
      const workspace = sessionWorkspace(exec)
      const runtime = resolveAeRuntime(config, workspace)
      if (!runtime?.aerender) throw new Error('aerender.exe not found next to AfterFX.exe; set aeExecutable in the plugin config')
      const projectPath = (await projectState(workspace)).file
      if (!projectPath || !existsSync(projectPath)) throw new Error('save the project first: ae_save, then ae_export_formats')
      const folder = args.folder
        ? resolveWorkspacePath(args.folder, exec, config, { kind: 'folder' })
        : join(workspace, 'deliverables')
      mkdirSync(folder, { recursive: true })

      const created = []
      for (const [index, format] of args.formats.entries()) {
        if (!Number.isFinite(Number(format?.width)) || !Number.isFinite(Number(format?.height))) {
          throw new Error(`formats[${index}] needs numeric width and height`)
        }
        const response = await command(workspace, 'reformat', {
          comp: args.comp,
          width: Number(format.width),
          height: Number(format.height),
          mode: format.mode === 'crop' ? 'crop' : 'fit',
          name: format.name,
        }, config.timeoutMs)
        if (response.ok !== true) throw new Error(response.error?.message ?? `reformat failed for ${format.width}x${format.height}`)
        created.push({ width: Number(format.width), height: Number(format.height), comp: response.data?.comp ?? format.name })
      }

      const saved = await command(workspace, 'save', { path: projectPath, overwrite: true }, Math.max(config.timeoutMs, 180000))
      if (saved.ok !== true) throw new Error(saved.error?.message ?? 'could not save the project before rendering')

      const outputs = []
      let failed = 0
      for (const [index, item] of created.entries()) {
        const output = resolveWorkspacePath(join(folder, `${sanitizeFilename(item.comp)}.mp4`), exec, config, { kind: 'output_path' })
        assertWritableTarget(output, true, 'output_path')
        const result = await runProcess(runtime.aerender, ['-project', projectPath, '-comp', item.comp, '-output', output], {
          timeoutMs: args.timeout_ms ?? config.renderTimeoutMs,
          cwd: workspace,
        })
        const bytes = existsSync(output) ? statSync(output).size : null
        const ok = result.code === 0 && bytes !== null
        if (!ok) failed += 1
        outputs.push({ index, comp: item.comp, width: item.width, height: item.height, output, ok, exitCode: result.code, bytes, durationMs: result.durationMs })
      }
      return { ok: failed === 0, project: projectPath, failed, outputs }
    },
  }))

  // ------------------------------------------------------------ ae_audio_markers
  tools.push(defineTool({
    name: 'ae_audio_markers',
    description: 'Read a WAV file, detect transient peaks on the host, and place timeline markers in a composition so cuts and text land on the beat.',
    parameters: {
      path: { type: 'string', required: true, description: 'WAV file inside the workspace.' },
      comp: { type: 'string', description: 'Composition to receive the markers; defaults to the active composition.' },
      threshold: { type: 'number', description: 'Peak threshold 0..1; defaults to 0.5.' },
      min_gap: { type: 'number', description: 'Minimum seconds between markers; defaults to 0.4.' },
      max_markers: { type: 'integer', description: 'Cap on markers; defaults to 24.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          durationSeconds: { type: 'number', required: true },
          peaks: { type: 'json', required: true },
          applied: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const file = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'audio' })
      const analysis = detectPeaks(readFileSync(file), {
        threshold: Number(args.threshold ?? 0.5),
        minGapSeconds: Number(args.min_gap ?? 0.4),
      })
      const peaks = analysis.peaks.slice(0, Number(args.max_markers ?? 24))
      const workspace = bridgeFor(sessionWorkspace(exec))
      const ops = peaks.map((time, index) => ({
        kind: 'marker',
        comp: args.comp,
        time,
        comment: `beat ${index + 1}`,
      }))
      let applied = 0
      if (ops.length > 0) {
        const response = await command(workspace, 'apply', { ops }, config.timeoutMs)
        if (response.ok !== true) throw new Error(response.error?.message ?? 'marker apply failed')
        applied = (response.data?.ops ?? []).filter((op) => op.ok).length
      }
      return { durationSeconds: analysis.durationSeconds, peaks, applied }
    },
  }))

  // -------------------------------------------------------------- ae_transition
  tools.push(defineTool({
    name: 'ae_transition',
    description: 'Animate a transition between two layers: push (both slide), wipe (linear wipe effect), zoom (incoming scales up) or flash (white flash over the cut). Keyframes are eased.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      type: { type: 'string', enum: ['push', 'wipe', 'zoom', 'flash'], description: 'Transition kind; defaults to push.' },
      from: { type: 'string', description: 'Outgoing layer (required for push).' },
      to: { type: 'string', required: true, description: 'Incoming layer.' },
      start: { type: 'number', description: 'Start time in seconds; defaults to 0.' },
      duration: { type: 'number', description: 'Transition length in seconds; defaults to 0.6.' },
      direction: { type: 'string', enum: ['left', 'right', 'up', 'down'], description: 'Push/wipe direction; defaults to left.' },
      ease: { type: 'string', enum: ['linear', 'in', 'out', 'both'], description: 'Keyframe easing; defaults to both.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          type: { type: 'string', required: true },
          direction: { type: 'string', required: true },
          from: { type: 'json', required: true },
          to: { type: 'string', required: true },
          start: { type: 'number', required: true },
          duration: { type: 'number', required: true },
          effect: { type: 'json' },
          layer: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.to) throw new Error('to layer is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'transition', {
        comp: args.comp,
        type: args.type ?? 'push',
        from: args.from,
        to: args.to,
        start: args.start ?? 0,
        duration: args.duration ?? 0.6,
        direction: args.direction ?? 'left',
        ease: args.ease ?? 'both',
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'transition failed')
      return response.data ?? {}
    },
  }))

  // ---------------------------------------------------------------- ae_parallax
  tools.push(defineTool({
    name: 'ae_parallax',
    description: 'Fake a camera dolly over flat layers: each layer moves and scales by its depth factor, so near elements travel more than far ones. One call turns a stack of stills into a parallax push.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layers: { type: 'array', required: true, description: 'Array of { name, depth } (depth 1 = far, larger = nearer).' },
      travel: { type: 'number', description: 'Horizontal/vertical travel in pixels at the nearest depth; defaults to 120.' },
      zoom: { type: 'number', description: 'Extra scale percent at the nearest depth; defaults to 10.' },
      start: { type: 'number', description: 'Start time in seconds; defaults to 0.' },
      duration: { type: 'number', description: 'Move length in seconds; defaults to 3.' },
      direction: { type: 'string', enum: ['left', 'right', 'up', 'down'], description: 'Camera travel direction; defaults to left.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          start: { type: 'number', required: true },
          duration: { type: 'number', required: true },
          direction: { type: 'string', required: true },
          travel: { type: 'number', required: true },
          zoom: { type: 'number', required: true },
          layers: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.layers) || args.layers.length === 0) throw new Error('layers must be a non-empty array')
      for (const [index, layer] of args.layers.entries()) {
        if (typeof layer?.name !== 'string' || layer.name === '') throw new Error(`layers[${index}].name must be a non-empty string`)
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'parallax', {
        comp: args.comp,
        layers: args.layers,
        travel: args.travel ?? 120,
        zoom: args.zoom ?? 10,
        start: args.start ?? 0,
        duration: args.duration ?? 3,
        direction: args.direction ?? 'left',
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'parallax failed')
      return response.data ?? {}
    },
  }))

  // ----------------------------------------------------------------- ae_grade
  tools.push(defineTool({
    name: 'ae_grade',
    description: 'Add a colour grade as an adjustment layer: warm, cool, cinematic, vintage, mono or punch. Built from native Tint / Brightness & Contrast / Vibrance / Black & White effects, scaled by strength.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      preset: { type: 'string', enum: ['warm', 'cool', 'cinematic', 'vintage', 'mono', 'punch'], description: 'Grade preset.' },
      strength: { type: 'number', description: 'Multiplier on the preset (1 = as designed, 0.5 = half); defaults to 1.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          preset: { type: 'string', required: true },
          strength: { type: 'number', required: true },
          layer: { type: 'string', required: true },
          effects: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.preset) throw new Error('preset is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'grade', {
        comp: args.comp,
        preset: args.preset,
        strength: args.strength ?? 1,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'grade failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------------ ae_duck
  tools.push(defineTool({
    name: 'ae_duck',
    description: 'Duck the music under dialogue: keyframes the music layer\'s Audio Levels down by db while any voice layer is on screen, with attack/release ramps. Overlapping voice ranges are merged.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      music: { type: 'string', required: true, description: 'Music layer name.' },
      voice: { type: 'array', required: true, description: 'Voice layer names; their in/out points define the ducking windows.' },
      db: { type: 'number', description: 'Duck amount in dB (negative); defaults to -6.' },
      attack: { type: 'number', description: 'Seconds to fade down; defaults to 0.25.' },
      release: { type: 'number', description: 'Seconds to fade back up; defaults to 0.5.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          music: { type: 'string', required: true },
          db: { type: 'number', required: true },
          attack: { type: 'number', required: true },
          release: { type: 'number', required: true },
          ducked: { type: 'json', required: true },
          keyframes: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.music) throw new Error('music layer is required')
      if (!Array.isArray(args.voice) || args.voice.length === 0) throw new Error('voice must be a non-empty array')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'duck', {
        comp: args.comp,
        music: args.music,
        voice: args.voice,
        db: args.db ?? -6,
        attack: args.attack ?? 0.25,
        release: args.release ?? 0.5,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'duck failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------------- ae_sfx
  tools.push(defineTool({
    name: 'ae_sfx',
    description: 'Place sound effects on the timeline: each item imports an audio file (WAV or MP3) and adds it at a time with an optional gain in dB. Pair with ae_audio_markers so hits land on the beat.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      items: { type: 'array', required: true, description: 'Array of { path, time, gain?, name? }; time in seconds, gain in dB.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          placed: { type: 'integer', required: true },
          failed: { type: 'json', required: true },
          layers: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.items) || args.items.length === 0) throw new Error('items must be a non-empty array')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const ops = []
      for (const [index, item] of args.items.entries()) {
        if (typeof item?.path !== 'string' || item.path === '') throw new Error(`items[${index}].path is required`)
        if (!Number.isFinite(Number(item.time))) throw new Error(`items[${index}].time must be a number`)
        const file = resolveWorkspacePath(item.path, exec, config, { mustExist: true, kind: 'audio' })
        ops.push({
          kind: 'audio',
          comp: args.comp,
          path: file,
          start: Number(item.time),
          gain: Number(item.gain ?? 0),
          name: item.name,
        })
      }
      const response = await command(workspace, 'apply', { ops }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'sfx apply failed')
      const rows = response.data?.ops ?? []
      const failed = rows.filter((row) => row.ok !== true).map((row) => ({ index: row.index, error: row.error }))
      return {
        ok: failed.length === 0,
        placed: rows.filter((row) => row.ok === true).length,
        failed,
        layers: rows.map((row) => row.result?.layer ?? null),
      }
    },
  }))

  // ---------------------------------------------------------------- ae_effects
  tools.push(defineTool({
    name: 'ae_effects',
    description: 'List the effects this After Effects install actually has, with display name, matchName and category. Filter first, then pass the matchName to ae_apply effect ops instead of guessing.',
    parameters: {
      filter: { type: 'string', description: 'Case-insensitive substring over display name, matchName and category.' },
      limit: { type: 'integer', description: 'Max rows; defaults to 200.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          total: { type: 'integer', required: true },
          count: { type: 'integer', required: true },
          effects: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'effects', {
        filter: args.filter ?? '',
        limit: args.limit ?? 200,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'effect enumeration failed')
      const data = response.data ?? {}
      return { total: Number(data.total ?? 0), count: Number(data.count ?? 0), effects: data.effects ?? [] }
    },
  }))

  // ----------------------------------------------------------- ae_apply_preset
  tools.push(defineTool({
    name: 'ae_apply_preset',
    description: 'Apply an After Effects animation preset (.ffx) to one or more layers. Point path at a preset inside the workspace (copy it from the AE Presets folder first).',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      layers: { type: 'array', description: 'Layer names or ids; use layer for a single one.' },
      layer: { type: 'string', description: 'Single layer name or id.' },
      path: { type: 'string', required: true, description: '.ffx preset inside the workspace.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          preset: { type: 'string', required: true },
          applied: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const file = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'preset' })
      const layers = Array.isArray(args.layers) && args.layers.length > 0 ? args.layers.map(String) : args.layer ? [String(args.layer)] : []
      if (layers.length === 0) throw new Error('pass layers or layer')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'preset', {
        comp: args.comp,
        layers,
        path: file,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'preset apply failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------ ae_expression_preset
  tools.push(defineTool({
    name: 'ae_expression_preset',
    description: 'Attach a vetted expression to a property: wiggle, loop, pulse, flicker, spin, bounce or fade. Saves remembering ES3 expression syntax and typos.',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      layer: { type: 'string', required: true, description: 'Layer name or id.' },
      property: { type: 'string', required: true, description: 'Property path, e.g. Transform/Rotation.' },
      preset: { type: 'string', enum: ['wiggle', 'loop', 'pulse', 'flicker', 'spin', 'bounce', 'fade'], description: 'Expression preset.' },
      params: { type: 'json', description: 'Preset parameters, e.g. {"freq":2,"amp":30}.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'json', required: true },
          layer: { type: 'string', required: true },
          property: { type: 'string', required: true },
          preset: { type: 'string', required: true },
          code: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer || !args.property) throw new Error('layer and property are required')
      const code = expressionFor(String(args.preset), args.params ?? {})
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'apply', {
        ops: [{ kind: 'expression', comp: args.comp, layer: args.layer, property: args.property, code }],
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'expression apply failed')
      const failed = (response.data?.ops ?? []).filter((op) => op.ok !== true)
      if (failed.length > 0) throw new Error(failed[0].error ?? 'expression was rejected')
      return { comp: args.comp ?? null, layer: String(args.layer), property: String(args.property), preset: String(args.preset), code }
    },
  }))

  // --------------------------------------------------------------- ae_text_box
  tools.push(defineTool({
    name: 'ae_text_box',
    description: 'Put a background box behind a text layer. Size and position are expressions driven by the text\'s sourceRectAtTime, so the box follows text edits automatically.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Text layer name or id.' },
      padding: { type: 'number', description: 'Padding in pixels around the text; defaults to 24.' },
      radius: { type: 'number', description: 'Corner radius in pixels; defaults to 12.' },
      color: { type: 'array', description: 'Fill colour [r,g,b] 0..1; defaults to black.' },
      opacity: { type: 'number', description: 'Fill opacity 0..1 or 0..100; defaults to 1.' },
      name: { type: 'string', description: 'Background layer name.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          layer: { type: 'string', required: true },
          text: { type: 'string', required: true },
          padding: { type: 'number', required: true },
          radius: { type: 'number', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer) throw new Error('layer is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'textbox', {
        comp: args.comp,
        layer: args.layer,
        padding: args.padding ?? 24,
        radius: args.radius ?? 12,
        color: args.color,
        opacity: args.opacity ?? 1,
        name: args.name,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'text box failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------- ae_trim_paths
  tools.push(defineTool({
    name: 'ae_trim_paths',
    description: 'Add a Trim Paths animator to a shape layer\'s first vector group and animate End from/to, giving a draw-on / write-on reveal. Works on shape layers with a vector group.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Shape layer name or id.' },
      start: { type: 'number', description: 'Start time in seconds; defaults to 0.' },
      duration: { type: 'number', description: 'Reveal length in seconds; defaults to 1.' },
      from: { type: 'number', description: 'Trim End start percent; defaults to 0.' },
      to: { type: 'number', description: 'Trim End end percent; defaults to 100.' },
      offset: { type: 'number', description: 'Trim Offset in degrees.' },
      ease: { type: 'string', enum: ['linear', 'in', 'out', 'both'], description: 'Keyframe easing; defaults to both.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          layer: { type: 'string', required: true },
          start: { type: 'number', required: true },
          duration: { type: 'number', required: true },
          from: { type: 'number', required: true },
          to: { type: 'number', required: true },
          keyframes: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer) throw new Error('layer is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'trim', {
        comp: args.comp,
        layer: args.layer,
        start: args.start ?? 0,
        duration: args.duration ?? 1,
        from: args.from ?? 0,
        to: args.to ?? 100,
        offset: args.offset,
        ease: args.ease ?? 'both',
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'trim paths failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------ ae_speed_ramp
  tools.push(defineTool({
    name: 'ae_speed_ramp',
    description: 'Time-remap a footage or precomp layer from a speed curve: points are { t, speed } in comp seconds, and the tool integrates them into time-remap keyframes. Text and shape layers cannot be remapped.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Footage or precomp layer name.' },
      points: { type: 'array', required: true, description: 'Array of { t, speed } ordered by t; speed 1 = normal, 2 = double, 0.5 = half.' },
      ease: { type: 'string', enum: ['linear', 'in', 'out', 'both'], description: 'Keyframe easing; defaults to linear.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          layer: { type: 'string', required: true },
          points: { type: 'integer', required: true },
          sourceSeconds: { type: 'number', required: true },
          keyframes: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer) throw new Error('layer is required')
      if (!Array.isArray(args.points) || args.points.length < 2) throw new Error('points must have at least 2 entries')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'speedramp', {
        comp: args.comp,
        layer: args.layer,
        points: args.points,
        ease: args.ease ?? 'linear',
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'speed ramp failed')
      return response.data ?? {}
    },
  }))

  // --------------------------------------------------------------- ae_organize
  tools.push(defineTool({
    name: 'ae_organize',
    description: 'Tidy the project panel: move compositions into one bin and footage/audio into others, optionally deleting empty comps, folding AE-created "<name> 个图层" folders and removing empty bins. Keeps the open composition untouched.',
    parameters: {
      removeEmpty: { type: 'boolean', description: 'Delete compositions with zero layers. Defaults to false.' },
      removeEmptyBins: { type: 'boolean', description: 'Delete empty project bins and fold "<name> 个图层" folders. Defaults to true.' },
      compsBin: { type: 'string', description: 'Bin name for comps; defaults to 01_合成.' },
      footageBin: { type: 'string', description: 'Bin name for footage; defaults to 02_素材.' },
      audioBin: { type: 'string', description: 'Bin name for audio-only footage; defaults to 03_音频.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          moved: { type: 'integer', required: true },
          removed: { type: 'integer', required: true },
          binsRemoved: { type: 'integer' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'organize', {
        removeEmpty: args.removeEmpty === true,
        removeEmptyBins: args.removeEmptyBins !== false,
        compsBin: args.compsBin,
        footageBin: args.footageBin,
        audioBin: args.audioBin,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'organize failed')
      return response.data ?? {}
    },
  }))

  // --------------------------------------------------------------- ae_explode
  tools.push(defineTool({
    name: 'ae_explode',
    description: 'Explode a layered source composition into separate layers inside a target comp, with anchor compensation so cropped AI layers line up. Use it to animate the inner layers individually instead of scaling the whole picture.',
    parameters: {
      source: { type: 'string', required: true, description: 'Layered source composition (imported .ai/.psd as comp).' },
      target: { type: 'string', required: true, description: 'Target composition to receive the exploded layers; create it first with ae_apply newComp.' },
      x: { type: 'number', description: 'Scene centre X in target pixels; defaults to target centre.' },
      y: { type: 'number', description: 'Scene centre Y in target pixels; defaults to target centre.' },
      scale: { type: 'number', description: 'Scene scale percent applied to every exploded layer; defaults to 100.' },
      start: { type: 'number', description: 'Layer start time in seconds.' },
      end: { type: 'number', description: 'Layer out point in seconds.' },
      prefix: { type: 'string', description: 'Layer name prefix; defaults to EX_.' },
      clear: { type: 'boolean', description: 'Remove existing layers in the target first. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', required: true },
          target: { type: 'string', required: true },
          layers: { type: 'integer', required: true },
          rows: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      if (!args.target) throw new Error('target composition is required (create it with ae_apply newComp first)')
      const response = await command(workspace, 'explode', {
        source: args.source,
        target: args.target,
        x: args.x,
        y: args.y,
        scale: args.scale ?? 100,
        start: args.start,
        end: args.end,
        prefix: args.prefix ?? 'EX_',
        clear: args.clear === true,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'explode failed')
      return response.data ?? {}
    },
  }))

  // --------------------------------------------------------------- ae_beat_map
  tools.push(defineTool({
    name: 'ae_beat_map',
    description: 'Detect BPM and a beat grid in a WAV, then place markers on every beat. Cuts can snap to these markers instead of guessing 4-second sections.',
    parameters: {
      path: { type: 'string', required: true, description: 'WAV file inside the workspace.' },
      comp: { type: 'string', description: 'Composition to receive markers; when omitted the grid is only returned.' },
      bpm: { type: 'number', description: 'Force a BPM instead of detecting it.' },
      threshold: { type: 'number', description: 'Onset threshold 0..1; defaults to 0.4.' },
      place: { type: 'boolean', description: 'Place markers when comp is given. Defaults to true.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          bpm: { type: 'number', required: true },
          beatSeconds: { type: 'number', required: true },
          beats: { type: 'json', required: true },
          applied: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const file = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'audio' })
      const analysis = detectPeaks(readFileSync(file), {
        threshold: Number(args.threshold ?? 0.4),
        minGapSeconds: 0.12,
      })
      const peaks = analysis.peaks
      if (peaks.length < 2) throw new Error('not enough onsets to estimate a beat')
      const intervals = []
      for (let i = 1; i < peaks.length; i += 1) intervals.push(peaks[i] - peaks[i - 1])
      const musical = intervals.filter((value) => value >= 0.3 && value <= 2.5)
      const usable = musical.length >= 2 ? musical : intervals
      usable.sort((a, b) => a - b)
      const median = usable[Math.floor(usable.length / 2)]
      const beatSeconds = Number(args.bpm) ? 60 / Number(args.bpm) : median
      if (!Number.isFinite(beatSeconds) || beatSeconds <= 0) throw new Error('could not estimate BPM; pass bpm')
      const bpm = Math.round((60 / beatSeconds) * 100) / 100
      const beats = []
      for (let t = peaks[0]; t <= analysis.durationSeconds - 0.001 && beats.length < 400; t += beatSeconds) {
        beats.push(Number(t.toFixed(3)))
      }
      let applied = 0
      if (args.comp && args.place !== false) {
        const workspace = bridgeFor(sessionWorkspace(exec))
        const ops = beats.map((time, index) => ({ kind: 'marker', comp: args.comp, time, comment: `beat ${index + 1}` }))
        const response = await command(workspace, 'apply', { ops }, config.timeoutMs)
        if (response.ok !== true) throw new Error(response.error?.message ?? 'marker apply failed')
        applied = (response.data?.ops ?? []).filter((op) => op.ok).length
      }
      return { bpm, beatSeconds: Number(beatSeconds.toFixed(4)), beats: beats.slice(0, 64), applied }
    },
  }))

  // --------------------------------------------------------- ae_render_queue
  tools.push(defineTool({
    name: 'ae_render_queue',
    description: 'Inspect and edit the render queue: list items with output path and output-module template, add a comp, set an item output/template, or remove an item. Rendering itself stays with ae_render.',
    parameters: {
      comp: { type: 'string', description: 'Composition for action=add.' },
      action: { type: 'string', enum: ['list', 'add', 'set', 'remove'], description: 'Defaults to list.' },
      index: { type: 'integer', description: '1-based queue item index for set/remove; defaults to the last item.' },
      output: { type: 'string', description: 'Output file path for set (workspace-relative or absolute inside it).' },
      omTemplate: { type: 'string', description: 'Output module template name for set, e.g. "H.264".' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          index: { type: 'integer' },
          comp: { type: 'string' },
          items: { type: 'json', required: true },
          total: { type: 'integer' },
          output: { type: 'string' },
          omTemplate: { type: 'string' },
          removed: { type: 'integer' },
          rendering: { type: 'boolean' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const output = typeof args.output === 'string' && args.output !== ''
        ? resolveWorkspacePath(args.output, exec, config, { kind: 'output_path' })
        : undefined
      const response = await command(workspace, 'rq', {
        action: args.action ?? 'list',
        comp: args.comp,
        index: args.index,
        output,
        omTemplate: args.omTemplate,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'render queue failed')
      return response.data ?? {}
    },
  }))

  // ----------------------------------------------------------- ae_footage_ops
  tools.push(defineTool({
    name: 'ae_footage_ops',
    description: 'Footage maintenance: list missing files, replace a footage source, reload from disk, set interpretation (fps / pixel aspect / alpha) or attach a proxy.',
    parameters: {
      action: { type: 'string', enum: ['missing', 'replace', 'reload', 'interpret', 'proxy', 'relink-folder'], description: 'Defaults to missing. relink-folder points every footage item at the same-named file in a folder.' },
      item: { type: 'string', description: 'Footage item name or id.' },
      path: { type: 'string', description: 'Replacement/proxy file, or the folder for relink-folder; pass "" to clear a proxy.' },
      onlyMissing: { type: 'boolean', description: 'relink-folder: only replace footage whose file is offline. Defaults to false.' },
      fps: { type: 'number', description: 'Conform frame rate for interpret.' },
      pixelAspect: { type: 'number', description: 'Pixel aspect ratio for interpret.' },
      alphaMode: { type: 'string', description: 'Alpha mode for interpret (e.g. straight, premultiplied).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          item: { type: 'string' },
          missing: { type: 'json' },
          count: { type: 'integer' },
          path: { type: 'string' },
          changed: { type: 'json' },
          proxy: { type: 'string' },
          replaced: { type: 'integer' },
          unmatched: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const action = args.action ?? 'missing'
      const file = typeof args.path === 'string' && args.path !== ''
        ? resolveWorkspacePath(args.path, exec, config, action === 'relink-folder' ? { kind: 'folder' } : { mustExist: true, kind: 'asset' })
        : args.path
      const response = await command(workspace, 'footageops', {
        action,
        onlyMissing: args.onlyMissing === true,
        item: args.item,
        path: file,
        fps: args.fps,
        pixelAspect: args.pixelAspect,
        alphaMode: args.alphaMode,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'footage op failed')
      return response.data ?? {}
    },
  }))

  // ----------------------------------------------------------- ae_project_ops
  tools.push(defineTool({
    name: 'ae_project_ops',
    description: 'Project panel operations: list items, activate (open) an item, rename, remove, or duplicate a composition. Also project maintenance: consolidate duplicate footage, remove unused footage, read project settings, list the fonts used by text layers, replace a font project-wide, and auto-fix drifted expression property names.',
    parameters: {
      action: { type: 'string', enum: ['list', 'activate', 'rename', 'remove', 'duplicate', 'consolidate', 'remove-unused', 'settings', 'fonts', 'replace-font', 'autofix'], description: 'Defaults to list.' },
      item: { type: 'string', description: 'Item name or id.' },
      newName: { type: 'string', description: 'New name for rename, or the copy name for duplicate.' },
      find: { type: 'string', description: 'replace-font/autofix: the PostScript font or property name to replace.' },
      replace: { type: 'string', description: 'replace-font/autofix: the new value.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          items: { type: 'json' },
          total: { type: 'integer' },
          item: { type: 'string' },
          name: { type: 'string' },
          id: { type: 'integer' },
          type: { type: 'string' },
          source: { type: 'string' },
          remaining: { type: 'integer' },
          before: { type: 'integer' },
          after: { type: 'integer' },
          fonts: { type: 'json' },
          count: { type: 'integer' },
          find: { type: 'string' },
          replace: { type: 'string' },
          replaced: { type: 'integer' },
          applied: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = args.action ?? 'list'
      const maintenance = ['consolidate', 'remove-unused', 'settings', 'fonts', 'replace-font', 'autofix']
      if (action !== 'list' && !maintenance.includes(action) && !args.item) throw new Error('item is required for this action')
      if ((action === 'replace-font' || action === 'autofix') && (!args.find || !args.replace)) {
        throw new Error(`${action} needs find and replace`)
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'projectops', {
        action,
        item: args.item,
        newName: args.newName,
        find: args.find,
        replace: args.replace,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'project op failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------------ ae_3d
  tools.push(defineTool({
    name: 'ae_3d',
    description: '3D scene control: create a camera (zoom, DOF, focus distance, aperture), a light (type, intensity, colour, cone), set a layer material (accepts lights, shadows, ambient/diffuse/specular, metal, reflection), or switch the comp renderer.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      action: { type: 'string', enum: ['camera', 'light', 'material', 'renderer', 'list'], description: 'Defaults to list.' },
      name: { type: 'string', description: 'Camera/light layer name.' },
      layer: { type: 'string', description: 'Layer for action=material.' },
      position: { type: 'array', description: '3D position [x,y,z].' },
      pointOfInterest: { type: 'array', description: 'Camera point of interest [x,y,z].' },
      zoom: { type: 'number', description: 'Camera zoom in pixels.' },
      dof: { type: 'boolean', description: 'Enable depth of field.' },
      focusDistance: { type: 'number', description: 'Focus distance.' },
      aperture: { type: 'number', description: 'Aperture.' },
      blurLevel: { type: 'number', description: 'DOF blur level percent.' },
      type: { type: 'string', enum: ['parallel', 'spot', 'point', 'ambient'], description: 'Light type.' },
      intensity: { type: 'number', description: 'Light intensity percent.' },
      color: { type: 'array', description: 'Light colour [r,g,b] 0..1.' },
      coneAngle: { type: 'number', description: 'Spot cone angle.' },
      coneFeather: { type: 'number', description: 'Spot cone feather.' },
      acceptsLights: { type: 'boolean', description: 'Material: accepts lights.' },
      castsShadows: { type: 'boolean', description: 'Material: casts shadows.' },
      ambient: { type: 'number', description: 'Material ambient 0..100.' },
      diffuse: { type: 'number', description: 'Material diffuse 0..100.' },
      specular: { type: 'number', description: 'Material specular intensity 0..100.' },
      shininess: { type: 'number', description: 'Material specular shininess 0..100.' },
      metal: { type: 'number', description: 'Material metal 0..100.' },
      reflection: { type: 'number', description: 'Material reflection intensity 0..100.' },
      threeD: { type: 'boolean', description: 'Material: force 3D layer on/off.' },
      value: { type: 'string', description: 'Renderer name for action=renderer.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          name: { type: 'string' },
          index: { type: 'integer' },
          layerId: { type: 'integer' },
          layer: { type: 'string' },
          threeD: { type: 'boolean' },
          comp: { type: 'string' },
          renderer: { type: 'string' },
          changed: { type: 'json' },
          layers3d: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, '3d', {
        comp: args.comp,
        action: args.action ?? 'list',
        name: args.name,
        layer: args.layer,
        position: args.position,
        pointOfInterest: args.pointOfInterest,
        zoom: args.zoom,
        dof: args.dof,
        focusDistance: args.focusDistance,
        aperture: args.aperture,
        blurLevel: args.blurLevel,
        type: args.type,
        intensity: args.intensity,
        color: args.color,
        coneAngle: args.coneAngle,
        coneFeather: args.coneFeather,
        acceptsLights: args.acceptsLights,
        castsShadows: args.castsShadows,
        ambient: args.ambient,
        diffuse: args.diffuse,
        specular: args.specular,
        shininess: args.shininess,
        metal: args.metal,
        reflection: args.reflection,
        threeD: args.threeD,
        value: args.value,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? '3d failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------- ae_text_animator
  tools.push(defineTool({
    name: 'ae_text_animator',
    description: 'Text animators with a range selector: animate position/scale/opacity/rotation/tracking/colour per character, with an optional 0→100 range reveal over a duration.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Text layer name or id.' },
      action: { type: 'string', enum: ['add', 'list', 'remove', 'set-selector'], description: 'Defaults to add. set-selector edits the range selector of an existing animator.' },
      animator: { type: 'json', description: 'For set-selector: animator name or 1-based index (defaults to the last one).' },
      name: { type: 'string', description: 'Animator name; defaults to dshAnim.' },
      position: { type: 'array', description: 'Position offset [x,y] or [x,y,z].' },
      scale: { type: 'array', description: 'Scale offset percent [x,y].' },
      opacity: { type: 'number', description: 'Opacity 0..100.' },
      rotation: { type: 'number', description: 'Rotation offset degrees.' },
      tracking: { type: 'number', description: 'Tracking offset.' },
      color: { type: 'array', description: 'Fill colour [r,g,b] 0..1.' },
      startPct: { type: 'number', description: 'Range start percent; defaults to 0.' },
      endPct: { type: 'number', description: 'Range end percent; defaults to 100.' },
      smoothness: { type: 'number', description: 'Range smoothness percent.' },
      offset: { type: 'number', description: 'Range selector offset.' },
      amount: { type: 'number', description: 'Range selector amount percent.' },
      units: { type: 'string', enum: ['percent', 'index'], description: 'Range selector units (not scriptable on every build).' },
      duration: { type: 'number', description: 'Animate range end 0→endPct over this many seconds.' },
      time: { type: 'number', description: 'Start time for the reveal; defaults to 0.' },
      index: { type: 'integer', description: 'Animator index for remove.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          layer: { type: 'string' },
          animator: { type: 'string' },
          index: { type: 'integer' },
          applied: { type: 'json' },
          duration: { type: 'json' },
          animators: { type: 'json' },
          removed: { type: 'integer' },
          remaining: { type: 'integer' },
          selector: { type: 'integer' },
          changed: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'textanim', {
        comp: args.comp,
        layer: args.layer,
        action: args.action ?? 'add',
        name: args.name,
        position: args.position,
        scale: args.scale,
        opacity: args.opacity,
        rotation: args.rotation,
        tracking: args.tracking,
        color: args.color,
        startPct: args.startPct,
        endPct: args.endPct,
        smoothness: args.smoothness,
        offset: args.offset,
        amount: args.amount,
        units: args.units,
        animator: args.animator,
        duration: args.duration,
        time: args.time,
        index: args.index,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'text animator failed')
      return response.data ?? {}
    },
  }))

  // ---------------------------------------------------------------- ae_path
  tools.push(defineTool({
    name: 'ae_path',
    description: 'Create a shape layer from custom bezier points, or read/rewrite the path of an EXISTING shape layer (action=get/set). The stroke is what makes ae_trim_paths look like real line drawing.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      action: { type: 'string', enum: ['create', 'get', 'set'], description: 'Defaults to create. get/set work on an existing shape layer (layer).' },
      layer: { type: 'string', description: 'Existing shape layer name or id for action=get/set.' },
      group: { type: 'integer', description: 'Which vector group to read/write (1-based; defaults to 1).' },
      atTime: { type: 'number', description: 'action=set: write the path as a keyframe at this time.' },
      name: { type: 'string', description: 'Layer name; defaults to Path.' },
      points: { type: 'array', description: 'Array of [x,y] or [x,y,[inX,inY],[outX,outY]] (create/set).' },
      closed: { type: 'boolean', description: 'Close the path; defaults to true.' },
      fill: { type: 'boolean', description: 'Add a fill; defaults to true.' },
      color: { type: 'array', description: 'Fill colour [r,g,b] 0..1.' },
      stroke: { type: 'boolean', description: 'Add a stroke. Defaults to true when strokeWidth is set.' },
      strokeColor: { type: 'array', description: 'Stroke colour [r,g,b] 0..1.' },
      strokeWidth: { type: 'number', description: 'Stroke width in pixels.' },
      dash: { type: 'number', description: 'Dash length.' },
      gap: { type: 'number', description: 'Dash gap.' },
      lineCap: { type: 'integer', description: '0 butt / 1 round / 2 square.' },
      lineJoin: { type: 'integer', description: '0 miter / 1 round / 2 bevel.' },
      position: { type: 'array', description: 'Layer position [x,y].' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          layer: { type: 'string', required: true },
          group: { type: 'integer' },
          index: { type: 'integer' },
          points: { type: 'integer', required: true },
          closed: { type: 'boolean' },
          keys: { type: 'integer' },
          atTime: { type: 'json' },
          path: { type: 'json' },
          fill: { type: 'boolean' },
          stroke: { type: 'boolean' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = args.action ?? 'create'
      if (action === 'create' && (!Array.isArray(args.points) || args.points.length < 2)) {
        throw new Error('points must have at least 2 vertices')
      }
      if (action !== 'create' && !args.layer) throw new Error(`action=${action} needs layer (an existing shape layer)`)
      if (action === 'set' && (!Array.isArray(args.points) || args.points.length < 2)) {
        throw new Error('action=set needs points (at least 2 vertices)')
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'path', {
        comp: args.comp,
        action,
        layer: args.layer,
        group: args.group,
        atTime: args.atTime,
        name: args.name,
        points: args.points,
        closed: args.closed,
        fill: args.fill,
        color: args.color,
        stroke: args.stroke,
        strokeColor: args.strokeColor,
        strokeWidth: args.strokeWidth,
        dash: args.dash,
        gap: args.gap,
        lineCap: args.lineCap,
        lineJoin: args.lineJoin,
        position: args.position,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'path failed')
      return response.data ?? {}
    },
  }))

  // -------------------------------------------------------- ae_shape_operator
  tools.push(defineTool({
    name: 'ae_shape_operator',
    description: 'Add a vector operator to a shape layer: trim (with optional 0→100 keyframes), repeater, round corners or pucker/bloat. Use list to see existing operators.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Shape layer name or id.' },
      action: { type: 'string', enum: ['trim', 'repeater', 'round', 'pucker', 'list', 'set', 'remove'], description: 'Defaults to trim. set/remove change or drop an existing operator (index).' },
      from: { type: 'number', description: 'Trim start percent.' },
      to: { type: 'number', description: 'Trim end percent; defaults to 100.' },
      offset: { type: 'number', description: 'Trim/repeater offset.' },
      duration: { type: 'number', description: 'Animate trim end over this many seconds.' },
      time: { type: 'number', description: 'Reveal start time; defaults to 0.' },
      copies: { type: 'number', description: 'Repeater copies; defaults to 3.' },
      radius: { type: 'number', description: 'Round corners radius; defaults to 10.' },
      amount: { type: 'number', description: 'Pucker/bloat amount; defaults to 30.' },
      index: { type: 'integer', description: 'Existing operator index (1-based) for action=set/remove.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          layer: { type: 'string' },
          action: { type: 'string' },
          kind: { type: 'string' },
          keys: { type: 'integer' },
          operators: { type: 'json' },
          matchName: { type: 'string' },
          applied: { type: 'json' },
          failed: { type: 'json' },
          removed: { type: 'integer' },
          remaining: { type: 'integer' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'shapeop', {
        comp: args.comp,
        layer: args.layer,
        action: args.action ?? 'trim',
        from: args.from,
        to: args.to,
        offset: args.offset,
        duration: args.duration,
        time: args.time,
        copies: args.copies,
        radius: args.radius,
        amount: args.amount,
        index: args.index,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'shape operator failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------ ae_find_image
  const PIXABAY_TOKEN_FILE = join(homedir(), '.dsh-ae', 'pixabay.token')

  function pixabayToken() {
    const fromEnv = String(process.env.PIXABAY_API_KEY ?? '').trim()
    if (fromEnv) return fromEnv
    try {
      const fromFile = readFileSync(PIXABAY_TOKEN_FILE, 'utf8').trim()
      if (fromFile) return fromFile
    } catch {
      /* no token file yet */
    }
    throw new Error(`Pixabay API key not found: set PIXABAY_API_KEY or write the key to ${PIXABAY_TOKEN_FILE}`)
  }

  function imageSafeName(text) {
    const cleaned = String(text ?? '')
      .replace(/[^0-9A-Za-z\u4e00-\u9fff]+/gu, '')
      .slice(0, 24)
    return cleaned || 'image'
  }

  tools.push(defineTool({
    name: 'ae_find_image',
    description: 'Search Pixabay for photos or short videos by theme keyword, download the best file into AE/素材库/图片/_候选 and append a row to 来源记录_图片.csv with the Pixabay page URL and license. Use it when a comp needs real photo/video texture instead of generic AI art; Pixabay content is free for commercial use without attribution.',
    parameters: {
      query: { type: 'string', required: true, description: 'Search terms, e.g. "red paper texture", "fireworks night".' },
      kind: { type: 'string', enum: ['图片', '视频'], description: 'Image or video; defaults to 图片.' },
      count: { type: 'integer', description: 'How many files to download; defaults to 3.' },
      min_width: { type: 'integer', description: 'Skip results narrower than this; defaults to 800.' },
      orientation: { type: 'string', enum: ['horizontal', 'vertical', 'all'], description: 'Defaults to horizontal.' },
      folder: { type: 'string', description: 'Destination inside the workspace; defaults to AE/素材库/图片/_候选.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', required: true },
          folder: { type: 'string', required: true },
          count: { type: 'integer', required: true },
          downloaded: { type: 'json', required: true },
          record: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const query = String(args.query ?? '').trim()
      if (query === '') throw new Error('query must be a non-empty search term')
      const kind = args.kind ?? '图片'
      const count = Math.max(1, Math.min(20, args.count ?? 3))
      const minWidth = Math.max(0, Number(args.min_width ?? 800))
      const orientation = args.orientation ?? 'horizontal'
      const token = pixabayToken()
      const workspace = sessionWorkspace(exec)
      const library = audioLibraryDir(workspace)
      const targetFolder = args.folder
        ? resolveWorkspacePath(args.folder, exec, config)
        : join(library, '图片', '_候选')
      mkdirSync(targetFolder, { recursive: true })
      const endpoint = kind === '视频' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/'
      const search = new URL(endpoint)
      search.searchParams.set('key', token)
      search.searchParams.set('q', query)
      search.searchParams.set('safesearch', 'true')
      search.searchParams.set('per_page', String(Math.min(200, Math.max(count * 5, 10))))
      if (kind !== '视频' && orientation !== 'all') search.searchParams.set('orientation', orientation)
      const response = await fetch(search, { headers: { 'user-agent': 'DSH-AE-Studio/1.0' } })
      if (!response.ok) throw new Error(`Pixabay search failed: HTTP ${response.status}`)
      const payload = await response.json()
      const hits = Array.isArray(payload.hits) ? payload.hits : []
      const record = join(library, '图片', '来源记录_图片.csv')
      mkdirSync(dirname(record), { recursive: true })
      if (!existsSync(record)) {
        writeFileSync(record, 'id,kind,tags,license,pageURL,file,downloadedAt\n', 'utf8')
      }
      const downloaded = []
      for (const hit of hits) {
        if (downloaded.length >= count) break
        let fileUrl = ''
        let width = Number(hit.imageWidth ?? 0)
        if (kind === '视频') {
          const video = hit.videos ?? {}
          fileUrl = video.large?.url ?? video.medium?.url ?? video.small?.url ?? ''
          width = Number(video.large?.width ?? video.medium?.width ?? 0)
        } else {
          fileUrl = hit.largeImageURL ?? hit.webformatURL ?? ''
          width = Number(hit.imageWidth ?? 0)
        }
        if (!fileUrl || width < minWidth) continue
        const extMatch = /\.(jpe?g|png|webp|mp4)$/iu.exec(fileUrl)
        const ext = extMatch ? extMatch[0].toLowerCase() : (kind === '视频' ? '.mp4' : '.jpg')
        const file = `${kind}_${imageSafeName(hit.tags || query)}_${hit.id}${ext}`
        const dest = join(targetFolder, file)
        const asset = await fetch(fileUrl, { headers: { 'user-agent': 'DSH-AE-Studio/1.0' } })
        if (!asset.ok) continue
        writeFileSync(dest, Buffer.from(await asset.arrayBuffer()))
        const line = [
          hit.id,
          kind,
          hit.tags ?? '',
          'Pixabay Content License',
          hit.pageURL ?? '',
          file,
          new Date().toISOString(),
        ].map(csvCell).join(',')
        writeFileSync(record, `${line}\n`, { flag: 'a', encoding: 'utf8' })
        downloaded.push({ id: hit.id, kind, tags: hit.tags ?? '', width, file, pageURL: hit.pageURL ?? '' })
      }
      if (downloaded.length === 0) {
        return {
          query,
          folder: targetFolder,
          count: 0,
          downloaded: [],
          note: `Pixabay returned ${hits.length} hit(s) but none matched min_width=${minWidth}; lower it or change the query.`,
        }
      }
      return {
        query,
        folder: targetFolder,
        count: downloaded.length,
        downloaded,
        record,
        note: 'Pixabay content is free for commercial use without attribution; the page URL is kept in the CSV.',
      }
    },
  }))

  // ------------------------------------------------------------- ae_audio_wav
  tools.push(defineTool({
    name: 'ae_audio_wav',
    description: 'Decode an audio file (MP3/M4A/WAV…) to WAV through After Effects itself so ae_beat_map can analyse it: creates a throwaway comp, renders it with the WAV output module, removes the temp items and returns the WAV path. Use it when beat mapping a downloaded MP3.',
    parameters: {
      path: { type: 'string', required: true, description: 'Audio file inside the workspace (mp3, m4a, wav…).' },
      output: { type: 'string', description: 'Target .wav path; defaults to <workspace>/临时/audio/<name>.wav.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          path: { type: 'string', required: true },
          bytes: { type: 'integer' },
          duration: { type: 'number' },
          template: { type: 'string' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const input = resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'audio' })
      const target = args.output
        ? resolveWorkspacePath(args.output, exec, config, { kind: 'output_path' })
        : join(workspace, '临时', 'audio', `${basename(input).replace(/\.[^.]+$/u, '')}.wav`)
      mkdirSync(dirname(target), { recursive: true })
      const response = await command(bridgeFor(workspace), 'audiowav', { path: input, output: target }, Math.max(config.timeoutMs, 600000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'audio conversion failed')
      let outputPath = response.data?.path ?? target
      if (response.data?.needsConvert === true) {
        aiffToWav(outputPath, target)
        rmSync(outputPath, { force: true })
        outputPath = target
      }
      return {
        ok: true,
        path: outputPath,
        bytes: existsSync(outputPath) ? statSync(outputPath).size : (response.data?.bytes ?? null),
        duration: response.data?.duration ?? null,
        template: response.data?.template ?? null,
      }
    },
  }))

  // ------------------------------------------------------------- ae_mask_path
  tools.push(defineTool({
    name: 'ae_mask_path',
    description: 'Add, remove, list, read or edit mask paths and keyframes on a layer: rect/ellipse/points, feather, opacity, expansion, inverted, mode. action=get returns the real vertices and tangents; path edits can be keyed with atTime.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Layer name or id.' },
      action: { type: 'string', enum: ['add', 'list', 'get', 'remove', 'set', 'keyframe'], description: 'Defaults to list.' },
      shape: { type: 'string', enum: ['rect', 'ellipse', 'points'], description: 'Mask shape for add/set.' },
      x: { type: 'number', description: 'Ellipse centre X.' },
      y: { type: 'number', description: 'Ellipse centre Y.' },
      width: { type: 'number', description: 'Ellipse width / rect padding helper.' },
      height: { type: 'number', description: 'Ellipse height.' },
      points: { type: 'array', description: 'Vertex list [[x,y],...] when shape=points.' },
      closed: { type: 'boolean', description: 'Close the path; defaults to true.' },
      padding: { type: 'number', description: 'Inset for the default rect; defaults to 0.' },
      feather: { type: 'number', description: 'Mask feather in pixels.' },
      opacity: { type: 'number', description: 'Mask opacity 0..100.' },
      expansion: { type: 'number', description: 'Mask expansion in pixels.' },
      inverted: { type: 'boolean', description: 'Invert the mask.' },
      mode: { type: 'string', enum: ['add', 'subtract', 'intersect', 'lighten', 'darken', 'difference', 'none'], description: 'Mask mode.' },
      index: { type: 'integer', description: 'Mask index (1-based) for remove/set.' },
      atTime: { type: 'number', description: 'Set the path at this time (creates a keyframe).' },
      name: { type: 'string', description: 'Mask name when adding.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          layer: { type: 'string', required: true },
          masks: { type: 'json' },
          index: { type: 'integer' },
          name: { type: 'string' },
          keys: { type: 'integer' },
          removed: { type: 'integer' },
          remaining: { type: 'integer' },
          atTime: { type: 'json' },
          action: { type: 'string' },
          closed: { type: 'boolean' },
          points: { type: 'integer' },
          path: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer) throw new Error('layer is required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'maskpath', {
        comp: args.comp,
        layer: args.layer,
        action: args.action ?? 'list',
        shape: args.shape,
        x: args.x,
        y: args.y,
        width: args.width,
        height: args.height,
        points: args.points,
        closed: args.closed,
        padding: args.padding,
        feather: args.feather,
        opacity: args.opacity,
        expansion: args.expansion,
        inverted: args.inverted,
        mode: args.mode,
        index: args.index,
        atTime: args.atTime,
        name: args.name,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'mask path failed')
      return response.data ?? {}
    },
  }))

  // --------------------------------------------------------- ae_keyframe_ops
  tools.push(defineTool({
    name: 'ae_keyframe_ops',
    description: 'Keyframe engineering: list, copy between properties, offset times, scale timing around an anchor, reverse order, or set spatial auto/linear tangents.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Source layer name or id.' },
      property: { type: 'string', required: true, description: 'Property path, e.g. Transform/Position.' },
      action: { type: 'string', enum: ['list', 'copy', 'offset', 'scale', 'reverse', 'tangent', 'clear', 'remove'], description: 'Defaults to list. clear drops every key; remove drops one (index or time).' },
      toLayer: { type: 'string', description: 'Destination layer for copy.' },
      toProperty: { type: 'string', description: 'Destination property for copy.' },
      delta: { type: 'number', description: 'Seconds to shift for offset.' },
      factor: { type: 'number', description: 'Timing multiplier for scale.' },
      anchor: { type: 'number', description: 'Anchor time for scale; defaults to first key.' },
      spatial: { type: 'string', enum: ['auto', 'linear'], description: 'Spatial tangent mode for tangent.' },
      index: { type: 'integer', description: 'Key index for action=remove (1-based).' },
      time: { type: 'number', description: 'Nearest key time to remove for action=remove.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          keys: { type: 'integer' },
          from: { type: 'json' },
          to: { type: 'json' },
          delta: { type: 'number' },
          factor: { type: 'number' },
          anchor: { type: 'number' },
          spatial: { type: 'string' },
          changed: { type: 'integer' },
          frames: { type: 'json' },
          note: { type: 'string' },
          property: { type: 'string' },
          cleared: { type: 'integer' },
          removed: { type: 'integer' },
          at: { type: 'number' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!args.layer || !args.property) throw new Error('layer and property are required')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'keyops', {
        comp: args.comp,
        layer: args.layer,
        property: args.property,
        action: args.action ?? 'list',
        toLayer: args.toLayer,
        toProperty: args.toProperty,
        delta: args.delta,
        index: args.index,
        time: args.time,
        factor: args.factor,
        anchor: args.anchor,
        spatial: args.spatial,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'keyframe op failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------- ae_expression_check
  tools.push(defineTool({
    name: 'ae_expression_check',
    description: 'Scan one comp or the whole project for broken expressions and report layer + property + error text.',
    parameters: {
      comp: { type: 'string', description: 'Only check this composition; omit to scan every comp.' },
      limit: { type: 'integer', description: 'Max errors to return; defaults to 200.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          errors: { type: 'integer', required: true },
          rows: { type: 'json', required: true },
          truncated: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'exprcheck', {
        comp: args.comp,
        limit: args.limit ?? 200,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'expression check failed')
      return response.data ?? {}
    },
  }))

  // ----------------------------------------------------------- ae_comp_check
  tools.push(defineTool({
    name: 'ae_comp_check',
    description: 'Health check for one composition: offline footage layers, zero-length layers and expression errors.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          layers: { type: 'integer', required: true },
          offline: { type: 'json', required: true },
          zeroLength: { type: 'json', required: true },
          expressionErrors: { type: 'integer', required: true },
          expressions: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'compcheck', { comp: args.comp }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'comp check failed')
      return response.data ?? {}
    },
  }))

  // ---------------------------------------------------------------- ae_dry_run
  tools.push(defineTool({
    name: 'ae_dry_run',
    description: 'Validate ae_apply ops without touching the project: After Effects resolves every comp, layer, property, font and file path and returns one error per bad op. Run this before a long ae_apply when names or paths are uncertain.',
    parameters: {
      ops: { type: 'array', required: true, description: 'The same op objects ae_apply accepts.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          failed: { type: 'integer', required: true },
          ops: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      if (!Array.isArray(args.ops) || args.ops.length === 0) throw new Error('ops must be a non-empty array')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'dryrun', { ops: normalizeApplyOps(args.ops, exec, config) }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'dry run failed')
      const data = response.data ?? {}
      const failed = Number(data.failed ?? 0)
      return { ok: failed === 0, failed, ops: data.ops ?? [] }
    },
  }))

  // ------------------------------------------------------------ ae_layer_map
  tools.push(defineTool({
    name: 'ae_layer_map',
    description: 'Lay every layer of a composition out in a numbered grid, render one PNG and return the number-to-layer mapping. Use it when imported artwork layers are all called "Object 1..N": read the PNG to see which object is which, then build with confidence. Layer transforms, parents and expressions are restored afterwards.',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      columns: { type: 'integer', description: 'Grid columns; defaults to ceil(sqrt(layers)).' },
      cell: { type: 'integer', description: 'Cell size in pixels; defaults to 300.' },
      path: { type: 'string', description: 'Output PNG; defaults to 临时/layer-map-<timestamp>.png.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          path: { type: 'string', required: true },
          columns: { type: 'integer', required: true },
          rows: { type: 'integer', required: true },
          cell: { type: 'integer', required: true },
          count: { type: 'integer', required: true },
          layers: { type: 'json', required: true },
          failures: { type: 'integer' },
          failedNames: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = sessionWorkspace(exec)
      const output = args.path
        ? resolveWorkspacePath(args.path, exec, config, { kind: 'output_path' })
        : join(workspace, '临时', `layer-map-${timestamp()}.png`)
      mkdirSync(dirname(output), { recursive: true })
      const response = await command(bridgeFor(workspace), 'layermap', {
        comp: args.comp ?? null,
        columns: args.columns ?? null,
        cell: args.cell ?? 300,
        path: output,
      }, Math.max(config.timeoutMs, 180000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'layer map failed')
      return response.data ?? { comp: String(args.comp ?? ''), path: output }
    },
  }))

  // ------------------------------------------------------------ ae_find_file
  tools.push(defineTool({
    name: 'ae_find_file',
    description: 'Search the workspace for files by name (case-insensitive substring) and return paths with size and mtime. Use it when a tool says a素材 does not exist: the same file often lives in 素材库\春节素材 and 素材库\素材1, and a wrong root wastes a round trip.',
    parameters: {
      name: { type: 'string', required: true, description: 'File-name substring, e.g. "春节素材 (26).eps".' },
      folder: { type: 'string', description: 'Folder inside the workspace; defaults to the workspace root.' },
      extensions: { type: 'array', description: 'Optional extension filter, e.g. [".ai", ".eps"].' },
      limit: { type: 'integer', description: 'Max matches; defaults to 20.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', required: true },
          count: { type: 'integer', required: true },
          matches: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const needle = String(args.name ?? '').trim().toLowerCase()
      if (needle === '') throw new Error('name must be a non-empty substring')
      const root = args.folder
        ? resolveWorkspacePath(args.folder, exec, config, { kind: 'folder' })
        : sessionWorkspace(exec)
      const limit = Math.max(1, Math.min(200, args.limit ?? 20))
      const exts = Array.isArray(args.extensions) && args.extensions.length
        ? args.extensions.map((value) => String(value).toLowerCase().replace(/^([^.])/u, '.$1'))
        : null
      const skip = new Set(['node_modules', '.git', '.split-probe'])
      const matches = []
      const walk = (dir, depth) => {
        if (matches.length >= limit || depth > 8) return
        let entries = []
        try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
        for (const entry of entries) {
          if (matches.length >= limit) return
          if (skip.has(entry.name)) continue
          const full = join(dir, entry.name)
          if (entry.isDirectory()) { walk(full, depth + 1); continue }
          if (!entry.name.toLowerCase().includes(needle)) continue
          if (exts && !exts.includes(extname(entry.name).toLowerCase())) continue
          let info = null
          try { info = statSync(full) } catch { continue }
          matches.push({
            path: relative(sessionWorkspace(exec), full).replace(/\\/gu, '/'),
            name: entry.name,
            bytes: info.size,
            modified: new Date(info.mtimeMs).toISOString(),
          })
        }
      }
      walk(root, 0)
      return { query: args.name, count: matches.length, matches }
    },
  }))

  // --------------------------------------------------------------- ae_preflight
  tools.push(defineTool({
    name: 'ae_preflight',
    description: 'Delivery gate for the open project: reports unsaved state, missing or substituted fonts, missing linked footage and broken expressions across every composition. Run before ae_save/ae_collect when the project came from somewhere else.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          saved: { type: 'boolean', required: true },
          projectFile: { type: 'json', required: true },
          comps: { type: 'json', required: true },
          missingFonts: { type: 'json', required: true },
          missingFootage: { type: 'json', required: true },
          expressionErrors: { type: 'json', required: true },
          emptyBins: { type: 'json' },
          looseBins: { type: 'json' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'preflight', {}, Math.max(config.timeoutMs, 180000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'preflight failed')
      const data = response.data ?? {}
      const missingFonts = data.missingFonts ?? []
      const missingFootage = data.missingFootage ?? []
      return {
        ok: missingFonts.length === 0 && missingFootage.length === 0,
        saved: data.saved === true,
        projectFile: data.projectFile ?? null,
        comps: data.comps ?? [],
        missingFonts,
        missingFootage,
        expressionErrors: data.expressionErrors ?? [],
        emptyBins: data.emptyBins ?? [],
        looseBins: data.looseBins ?? [],
      }
    },
  }))

  // ------------------------------------------------------------------ ae_verify
  tools.push(defineTool({
    name: 'ae_verify',
    description: 'Read back properties after an edit and assert them: each check names comp/layer/property and an optional expect value. Returns the live value, keyframe count and, when expect is given, whether it matched. This is how you prove an edit landed instead of assuming it did.',
    parameters: {
      checks: { type: 'array', required: true, description: 'Array of { comp, layer, property, expect? }.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          failed: { type: 'integer', required: true },
          mismatched: { type: 'integer', required: true },
          checks: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      if (!Array.isArray(args.checks) || args.checks.length === 0) throw new Error('checks must be a non-empty array')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'verify', { checks: args.checks }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'verify failed')
      const checks = (response.data?.checks ?? []).map((entry, index) => {
        const expect = args.checks[index]?.expect
        const resolved = entry.error === null || entry.error === undefined
        const matched = expect === undefined ? null : resolved && sameValue(entry.value, expect)
        return { ...entry, expect: expect ?? null, matched }
      })
      const failed = checks.filter((entry) => entry.error !== null && entry.error !== undefined).length
      const mismatched = checks.filter((entry) => entry.matched === false).length
      return { ok: failed === 0 && mismatched === 0, failed, mismatched, checks }
    },
  }))

  // -------------------------------------------------------------- ae_subtitles
  tools.push(defineTool({
    name: 'ae_subtitles',
    description: 'Lay a subtitle track into a composition: one centred text layer per cue, in/out points from the cue times. Cues are { text, start, end } in seconds. Cheaper and more consistent than one ae_apply text op per line.',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      cues: { type: 'array', required: true, description: 'Array of { text, start, end }; start/end in seconds.' },
      font: { type: 'string', description: 'PostScript font name; defaults to the AE default font.' },
      size: { type: 'number', description: 'Font size in pixels.' },
      color: { type: 'array', description: 'Fill colour [r, g, b] in 0..1.' },
      y: { type: 'number', description: 'Baseline Y in composition pixels; defaults to 88% of the height.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          count: { type: 'integer', required: true },
          layers: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.cues) || args.cues.length === 0) throw new Error('cues must be a non-empty array')
      for (const [index, cue] of args.cues.entries()) {
        if (typeof cue?.text !== 'string' || cue.text.trim() === '') throw new Error(`cues[${index}].text must be a non-empty string`)
        if (!Number.isFinite(Number(cue.start)) || !Number.isFinite(Number(cue.end))) throw new Error(`cues[${index}] needs numeric start and end`)
        if (Number(cue.end) <= Number(cue.start)) throw new Error(`cues[${index}].end must be after start`)
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'subtitles', {
        comp: args.comp,
        cues: args.cues,
        font: args.font,
        size: args.size,
        color: args.color,
        y: args.y,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'subtitles failed')
      const data = response.data ?? {}
      return { comp: data.comp ?? args.comp ?? '', count: Number(data.count ?? 0), layers: data.layers ?? [] }
    },
  }))

  // ---------------------------------------------------------------- ae_reformat
  tools.push(defineTool({
    name: 'ae_reformat',
    description: 'Derive a delivery format from a composition: creates a new comp at the target size, nests the source and fits or crops it, with an optional background colour. Use it for vertical/square cuts instead of hand-scaling layers.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Source composition name or id.' },
      width: { type: 'integer', description: 'Target width in pixels; defaults to 1080.' },
      height: { type: 'integer', description: 'Target height in pixels; defaults to 1920.' },
      mode: { type: 'string', enum: ['fit', 'crop'], description: 'fit shows the whole frame, crop fills it. Defaults to fit.' },
      name: { type: 'string', description: 'New composition name; defaults to <source>_<w>x<h>.' },
      duration: { type: 'number', description: 'Duration in seconds; defaults to the source duration.' },
      bg: { type: 'array', description: 'Optional background colour [r, g, b] in 0..1.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          id: { type: 'json', required: true },
          width: { type: 'integer', required: true },
          height: { type: 'integer', required: true },
          mode: { type: 'string', required: true },
          scale: { type: 'number', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Number.isFinite(Number(args.width ?? 1080)) || Number(args.width ?? 1080) <= 0) throw new Error('width must be a positive number')
      if (!Number.isFinite(Number(args.height ?? 1920)) || Number(args.height ?? 1920) <= 0) throw new Error('height must be a positive number')
      const mode = args.mode === 'crop' ? 'crop' : 'fit'
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'reformat', {
        comp: args.comp,
        width: Number(args.width ?? 1080),
        height: Number(args.height ?? 1920),
        mode,
        name: args.name,
        duration: args.duration,
        bg: args.bg,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'reformat failed')
      const data = response.data ?? {}
      return {
        comp: data.comp ?? args.name ?? '',
        id: data.id ?? null,
        width: Number(data.width ?? args.width ?? 0),
        height: Number(data.height ?? args.height ?? 0),
        mode: data.mode ?? mode,
        scale: Number(data.scale ?? 1),
      }
    },
  }))

  // ----------------------------------------------------------- ae_contact_sheet
  tools.push(defineTool({
    name: 'ae_contact_sheet',
    description: 'Render several moments of a composition into one PNG grid (one tile per time) so a single read_image shows the whole animation. AE builds the sheet internally; the temporary comp and stills are removed afterwards.',
    parameters: {
      comp: { type: 'string', description: 'Composition name or id; defaults to the active composition.' },
      times: { type: 'array', required: true, description: 'Times in seconds, e.g. [0, 0.5, 1, 2].' },
      columns: { type: 'integer', description: 'Tiles per row; defaults to 3.' },
      downscale: { type: 'integer', description: 'Tile width in pixels; defaults to 320.' },
      path: { type: 'string', description: 'Output PNG path; defaults to shots/contact-<timestamp>.png.' },
      labels: { type: 'boolean', description: 'Burn the time (e.g. 1.20s) into each tile. Defaults to false.' },
      allow_overwrite: { type: 'boolean', description: 'Replace an existing PNG. Defaults to false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          frames: { type: 'integer', required: true },
          columns: { type: 'integer', required: true },
          rows: { type: 'integer', required: true },
          bytes: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.times) || args.times.length === 0) throw new Error('times must be a non-empty array')
      if (!args.times.every((time) => Number.isFinite(Number(time)))) throw new Error('times must be numbers (seconds)')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const columns = Math.max(1, Math.min(6, Number(args.columns ?? 3)))
      const downscale = Math.max(80, Math.min(960, Number(args.downscale ?? 320)))
      const output = args.path
        ? resolveWorkspacePath(args.path, exec, config, { kind: 'path' })
        : join(workspace, 'shots', `contact-${Date.now()}.png`)
      assertWritableTarget(output, args.allow_overwrite === true, 'path')
      const response = await command(workspace, 'contact', {
        comp: args.comp,
        times: args.times.map(Number),
        columns,
        downscale,
        labels: args.labels === true,
        path: output,
      }, Math.max(config.timeoutMs, 300000))
      if (response.ok !== true) throw new Error(response.error?.message ?? 'contact sheet failed')
      const data = response.data ?? {}
      // The bridge already waits for the flush; poll briefly anyway for slow disks.
      let bytes = null
      for (let attempt = 0; attempt < 30 && bytes === null; attempt += 1) {
        if (existsSync(output)) bytes = statSync(output).size
        else await new Promise((done) => setTimeout(done, 100))
      }
      if (bytes === null) throw new Error(`contact sheet was not written: ${output}`)
      return {
        path: data.path ?? output,
        frames: Number(data.frames ?? args.times.length),
        columns: Number(data.columns ?? columns),
        rows: Number(data.rows ?? Math.ceil(args.times.length / columns)),
        bytes,
      }
    },
  }))

  // --------------------------------------------------------------- ae_templates
  tools.push(defineTool({
    name: 'ae_templates',
    description: 'List which render output-module templates this After Effects install actually has (H.264, Lossless, ProRes, PNG Sequence, …) by testing them on a throwaway render-queue item. Use the surviving names with ae_render om_template.',
    parameters: {
      comp: { type: 'string', description: 'Composition used for the test item; defaults to the active composition.' },
      names: { type: 'array', description: 'Template names to test; defaults to a common set.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          available: { type: 'json', required: true },
          missing: { type: 'json', required: true },
          tested: { type: 'integer', required: true },
          current: { type: 'string', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'templates', {
        comp: args.comp,
        names: Array.isArray(args.names) && args.names.length > 0 ? args.names.map(String) : undefined,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'template probe failed')
      const data = response.data ?? {}
      return {
        available: data.available ?? [],
        missing: data.missing ?? [],
        tested: Number(data.tested ?? 0),
        current: String(data.current ?? ''),
      }
    },
  }))

  // ------------------------------------------------------------ ae_render_batch
  tools.push(defineTool({
    name: 'ae_render_batch',
    description: 'Render several compositions (or several frame ranges of one composition) in one call: each item runs aerender sequentially against the saved project and reports its own exit code, duration and bytes. Stop-on-error is optional.',
    parameters: {
      items: { type: 'array', required: true, description: 'Array of { comp, output, frame_start?, frame_end?, om_template?, rs_template? }.' },
      project: { type: 'string', description: 'Project .aep; defaults to the currently open project file.' },
      allow_overwrite: { type: 'boolean', description: 'Replace existing outputs. Defaults to false.' },
      stop_on_error: { type: 'boolean', description: 'Abort the remaining items after the first failure. Defaults to false.' },
      timeout_ms: { type: 'integer', description: 'Per-item timeout; defaults to renderTimeoutMs.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          project: { type: 'string', required: true },
          failed: { type: 'integer', required: true },
          durationMs: { type: 'integer', required: true },
          results: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.items) || args.items.length === 0) throw new Error('items must be a non-empty array')
      const workspace = sessionWorkspace(exec)
      const runtime = resolveAeRuntime(config, workspace)
      if (!runtime?.aerender) throw new Error('aerender.exe not found next to AfterFX.exe; set aeExecutable in the plugin config')
      const projectPath = args.project
        ? resolveWorkspacePath(args.project, exec, config, { mustExist: true, kind: 'project' })
        : (await projectState(workspace)).file
      if (!projectPath || !existsSync(projectPath)) {
        throw new Error('no saved .aep to render: call ae_save first, or pass project explicitly')
      }
      const started = Date.now()
      const results = []
      let failed = 0
      for (const [index, item] of args.items.entries()) {
        if (typeof item?.comp !== 'string' || item.comp === '') throw new Error(`items[${index}].comp must be a non-empty string`)
        if (typeof item?.output !== 'string' || item.output === '') throw new Error(`items[${index}].output must be a non-empty path`)
        const output = resolveWorkspacePath(item.output, exec, config, { kind: 'output_path' })
        assertWritableTarget(output, args.allow_overwrite === true, 'output_path')
        const renderArgs = ['-project', projectPath, '-comp', item.comp, '-output', output]
        if (item.frame_start !== undefined && item.frame_start !== null) renderArgs.push('-s', String(item.frame_start))
        if (item.frame_end !== undefined && item.frame_end !== null) renderArgs.push('-e', String(item.frame_end))
        if (item.om_template) renderArgs.push('-OMtemplate', String(item.om_template))
        if (item.rs_template) renderArgs.push('-RStemplate', String(item.rs_template))
        const result = await runProcess(runtime.aerender, renderArgs, {
          timeoutMs: args.timeout_ms ?? config.renderTimeoutMs,
          cwd: workspace,
        })
        const bytes = existsSync(output) ? statSync(output).size : null
        const ok = result.code === 0 && bytes !== null
        if (!ok) failed += 1
        results.push({
          index,
          comp: item.comp,
          output,
          ok,
          exitCode: result.code,
          durationMs: result.durationMs,
          timedOut: result.timedOut === true,
          bytes,
          stderr: clipTail(result.stderr, 2000),
        })
        if (!ok && args.stop_on_error === true) break
      }
      return { ok: failed === 0, project: projectPath, failed, durationMs: Date.now() - started, results }
    },
  }))

  // ------------------------------------------------------------------ ae_time
  tools.push(defineTool({
    name: 'ae_time',
    description: 'Read or move the CTI (current-time indicator) and set the work area of a composition: action=get returns time/frame/fps/duration/work area; action=set moves the CTI (seconds); action=workarea sets start+duration. Use it before previews/renders that must land on an exact time.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      action: { type: 'string', enum: ['get', 'set', 'workarea'], description: 'Defaults to get.' },
      time: { type: 'number', description: 'Seconds for action=set.' },
      start: { type: 'number', description: 'Work-area start in seconds for action=workarea.' },
      duration: { type: 'number', description: 'Work-area length in seconds for action=workarea.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          comp: { type: 'string', required: true },
          time: { type: 'number' },
          frame: { type: 'integer' },
          fps: { type: 'number' },
          duration: { type: 'number' },
          start: { type: 'number' },
          workAreaStart: { type: 'number' },
          workAreaDuration: { type: 'number' },
          displayStartTime: { type: 'number' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'time', {
        comp: args.comp,
        action: args.action ?? 'get',
        time: args.time,
        start: args.start,
        duration: args.duration,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'time op failed')
      return response.data ?? {}
    },
  }))

  // --------------------------------------------------------------- ae_markers
  tools.push(defineTool({
    name: 'ae_markers',
    description: 'Marker management on a composition or a layer: list them (index/time/comment/chapter/url/duration), add one at a time, remove by index, find the nearest one to a time, or snap the CTI to the nearest marker. ae_beat_map only creates markers; this is how you inspect and clean them.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      action: { type: 'string', enum: ['list', 'add', 'remove', 'nearest', 'snap'], description: 'Defaults to list.' },
      layer: { type: 'string', description: 'Layer name or id for layer markers; omit for comp markers.' },
      time: { type: 'number', description: 'Seconds for add/nearest/snap (nearest/snap default to the CTI).' },
      index: { type: 'integer', description: '1-based marker index for remove (defaults to the last marker).' },
      comment: { type: 'string', description: 'Marker comment for add.' },
      duration: { type: 'number', description: 'Marker duration in seconds for add.' },
      chapter: { type: 'string', description: 'Chapter name for add.' },
      url: { type: 'string', description: 'URL for add.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          owner: { type: 'string', required: true },
          count: { type: 'integer' },
          markers: { type: 'json' },
          time: { type: 'number' },
          at: { type: 'number' },
          removed: { type: 'integer' },
          marker: { type: 'json' },
          probe: { type: 'number' },
          delta: { type: 'number' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'markers', {
        comp: args.comp,
        action: args.action ?? 'list',
        layer: args.layer,
        time: args.time,
        index: args.index,
        comment: args.comment,
        duration: args.duration,
        chapter: args.chapter,
        url: args.url,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'marker op failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------- ae_layer_ops
  tools.push(defineTool({
    name: 'ae_layer_ops',
    description: 'Layer-level operations beyond ae_apply: duplicate a layer, read/switch every layer switch (guide, shy, solo, lock, enabled, 3D, adjustment, motion blur, frame blending, quality best/draft, collapse transformation, preserve transparency, time remap), separate/combine position dimensions, reorder a layer, or remove one.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Layer name or id.' },
      action: { type: 'string', enum: ['info', 'duplicate', 'switch', 'separate-dimensions', 'combine-dimensions', 'reorder', 'remove'], description: 'Defaults to info.' },
      name: { type: 'string', description: 'New layer name for duplicate.' },
      switches: { type: 'json', description: 'For action=switch: {guide?:bool, shy?:bool, solo?:bool, locked?:bool, enabled?:bool, threeD?:bool, adjustment?:bool, motionBlur?:bool, frameBlending?:bool, collapse?:bool, preserveTransparency?:bool, quality?:"best"|"draft", timeRemap?:bool}.' },
      before: { type: 'string', description: 'For reorder: move before this layer.' },
      after: { type: 'string', description: 'For reorder: move after this layer.' },
      index: { type: 'integer', description: 'For reorder: target 1-based layer index.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          layer: { type: 'string', required: true },
          comp: { type: 'string' },
          index: { type: 'integer' },
          id: { type: 'json' },
          type: { type: 'string' },
          matchName: { type: 'string' },
          inPoint: { type: 'number' },
          outPoint: { type: 'number' },
          startTime: { type: 'number' },
          parent: { type: 'json' },
          switches: { type: 'json' },
          applied: { type: 'json' },
          failed: { type: 'json' },
          source: { type: 'string' },
          name: { type: 'string' },
          dimensionsSeparated: { type: 'boolean' },
          layers: { type: 'integer' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (args.action === 'switch' && (args.switches === undefined || args.switches === null)) {
        throw new Error('action=switch needs a switches object, e.g. {"guide": true}')
      }
      if (args.action === 'reorder' && args.before === undefined && args.after === undefined && args.index === undefined) {
        throw new Error('action=reorder needs before, after or index')
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'layerops', {
        comp: args.comp,
        layer: args.layer,
        action: args.action ?? 'info',
        name: args.name,
        switches: args.switches,
        before: args.before,
        after: args.after,
        index: args.index,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'layer op failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------ ae_effect_ops
  tools.push(defineTool({
    name: 'ae_effect_ops',
    description: 'Per-layer effect editing: list the effects on a layer with every parameter, set one parameter, remove an effect, rename it, reorder it, or copy it (with parameter values) to another layer. ae_apply only adds effects; this is how you read and change them afterwards.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Layer name or id.' },
      action: { type: 'string', enum: ['list', 'set', 'remove', 'rename', 'reorder', 'copy'], description: 'Defaults to list.' },
      effect: { type: 'string', description: 'Effect name, matchName or 1-based index (prefix of the parade).' },
      param: { type: 'string', description: 'Parameter name or matchName for action=set.' },
      value: { type: 'json', description: 'New value for action=set.' },
      name: { type: 'string', description: 'New effect name for rename, or the copied effect name for copy.' },
      index: { type: 'integer', description: 'Target position for action=reorder.' },
      targetLayer: { type: 'string', description: 'Destination layer for action=copy (defaults to the same layer).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          layer: { type: 'string', required: true },
          comp: { type: 'string' },
          count: { type: 'integer' },
          effects: { type: 'json' },
          effect: { type: 'string' },
          param: { type: 'string' },
          value: { type: 'json' },
          remaining: { type: 'integer' },
          matchName: { type: 'string' },
          from: { type: 'string' },
          to: { type: 'string' },
          copied: { type: 'json' },
          skipped: { type: 'json' },
          index: { type: 'integer' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (args.action === 'set' && (args.param === undefined || args.value === undefined)) {
        throw new Error('action=set needs param and value')
      }
      if (['set', 'remove', 'rename', 'reorder', 'copy'].includes(args.action ?? '') && !args.effect) {
        throw new Error(`action=${args.action} needs effect (name, matchName or index)`)
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'effectops', {
        comp: args.comp,
        layer: args.layer,
        action: args.action ?? 'list',
        effect: args.effect,
        param: args.param,
        value: args.value,
        name: args.name,
        index: args.index,
        targetLayer: args.targetLayer,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'effect op failed')
      return response.data ?? {}
    },
  }))

  // -------------------------------------------------------------- ae_comp_ops
  tools.push(defineTool({
    name: 'ae_comp_ops',
    description: 'Composition-level switches that ae_apply does not cover: motion blur (on/off, samples per frame, adaptive limit, shutter angle/phase), background colour, and pixel aspect ratio.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      motionBlur: { type: 'boolean', description: 'Enable/disable motion blur for the comp.' },
      motionBlurSamples: { type: 'integer', description: 'Motion blur samples per frame.' },
      motionBlurAdaptiveLimit: { type: 'integer', description: 'Adaptive sample limit.' },
      shutterAngle: { type: 'number', description: 'Shutter angle in degrees (default 180).' },
      shutterPhase: { type: 'number', description: 'Shutter phase in degrees.' },
      bgColor: { type: 'array', description: 'Background colour [r,g,b] 0..1.' },
      pixelAspect: { type: 'number', description: 'Pixel aspect ratio.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comp: { type: 'string', required: true },
          applied: { type: 'json', required: true },
          failed: { type: 'json', required: true },
          state: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'compops', {
        comp: args.comp,
        motionBlur: args.motionBlur,
        motionBlurSamples: args.motionBlurSamples,
        motionBlurAdaptiveLimit: args.motionBlurAdaptiveLimit,
        shutterAngle: args.shutterAngle,
        shutterPhase: args.shutterPhase,
        bgColor: args.bgColor,
        pixelAspect: args.pixelAspect,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message || 'comp op failed')
      return response.data ?? {}
    },
  }))

  // ---------------------------------------------------------------- ae_mogrt
  tools.push(defineTool({
    name: 'ae_mogrt',
    description: 'Essential Graphics / Motion Graphics templates: list the property controllers a comp exposes, add a property controller (canAddToMotionGraphicsTemplate + addToMotionGraphicsTemplateAs), and attempt a .mogrt export. AE refuses export without at least one controller; on AE 26.5x89 this export API returns false even with controllers, in which case finish from Window > Essential Graphics.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      action: { type: 'string', enum: ['controllers', 'add', 'export'], description: 'Defaults to controllers.' },
      layer: { type: 'string', description: 'Layer for action=add.' },
      property: { type: 'string', description: 'Property path for action=add, e.g. "Transform/Opacity" or "ADBE Text Properties/ADBE Text Document".' },
      name: { type: 'string', description: 'Controller name shown in the template for action=add.' },
      path: { type: 'string', description: 'Output .mogrt path inside the workspace for action=export.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          comp: { type: 'string', required: true },
          count: { type: 'integer' },
          names: { type: 'json' },
          templateName: { type: 'json' },
          layer: { type: 'string' },
          property: { type: 'string' },
          added: { type: 'boolean' },
          exported: { type: 'boolean' },
          path: { type: 'string' },
          exists: { type: 'boolean' },
          bytes: { type: 'integer' },
          note: { type: 'string' },
          property: { type: 'string' },
          cleared: { type: 'integer' },
          removed: { type: 'integer' },
          at: { type: 'number' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = args.action ?? 'controllers'
      if (action === 'add' && (!args.layer || !args.property)) throw new Error('action=add needs layer and property')
      if (action === 'export' && !args.path) throw new Error('action=export needs a path ending in .mogrt')
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'mogrt', {
        comp: args.comp,
        action,
        layer: args.layer,
        property: args.property,
        name: args.name,
        path: args.path,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'mogrt op failed')
      return response.data ?? {}
    },
  }))

  // ------------------------------------------------------------- ae_text_style
  tools.push(defineTool({
    name: 'ae_text_style',
    description: 'Restyle an EXISTING text layer in place — font, size, fill, stroke, tracking, leading, baseline shift, faux bold/italic, justification and even the text itself — without rebuilding the layer, so its keyframes and animators survive.',
    parameters: {
      comp: { type: 'string', required: true, description: 'Composition name or id.' },
      layer: { type: 'string', required: true, description: 'Text layer name or id.' },
      text: { type: 'string', description: 'New text content (keeps the layer).' },
      font: { type: 'string', description: 'PostScript font name; validated against app.fonts first.' },
      size: { type: 'number', description: 'Font size in pixels.' },
      color: { type: 'array', description: 'Fill colour [r,g,b] 0..1 (enables fill).' },
      strokeColor: { type: 'array', description: 'Stroke colour [r,g,b] 0..1 (enables stroke).' },
      strokeWidth: { type: 'number', description: 'Stroke width in pixels.' },
      tracking: { type: 'number', description: 'Tracking (letter spacing).' },
      leading: { type: 'number', description: 'Leading (line spacing).' },
      baselineShift: { type: 'number', description: 'Baseline shift in pixels.' },
      fauxBold: { type: 'boolean', description: 'Synthetic bold.' },
      fauxItalic: { type: 'boolean', description: 'Synthetic italic.' },
      justification: { type: 'string', enum: ['left', 'center', 'right', 'full'], description: 'Paragraph justification.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          layer: { type: 'string', required: true },
          applied: { type: 'json', required: true },
          state: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const fields = ['text', 'font', 'size', 'color', 'strokeColor', 'strokeWidth', 'tracking', 'leading',
        'baselineShift', 'fauxBold', 'fauxItalic', 'justification']
      if (!fields.some((field) => args[field] !== undefined)) {
        throw new Error(`textstyle needs at least one of ${fields.join(', ')}`)
      }
      const workspace = bridgeFor(sessionWorkspace(exec))
      const response = await command(workspace, 'textstyle', {
        comp: args.comp,
        layer: args.layer,
        text: args.text,
        font: args.font,
        size: args.size,
        color: args.color,
        strokeColor: args.strokeColor,
        strokeWidth: args.strokeWidth,
        tracking: args.tracking,
        leading: args.leading,
        baselineShift: args.baselineShift,
        fauxBold: args.fauxBold,
        fauxItalic: args.fauxItalic,
        justification: args.justification,
      }, config.timeoutMs)
      if (response.ok !== true) throw new Error(response.error?.message ?? 'text style failed')
      return response.data ?? {}
    },
  }))

  // -------------------------------------------------------------- ae_checkpoint
  tools.push(defineTool({
    name: 'ae_checkpoint',
    description: 'Named project checkpoints: save the open project as <state>/checkpoints/<stamp>-<name>.aep, list them, or restore one (the current project is closed without saving, then the checkpoint is opened). Use it before risky experiments; ae_undo only walks the automatic backup ring.',
    parameters: {
      action: { type: 'string', enum: ['save', 'list', 'restore'], description: 'Defaults to save.' },
      name: { type: 'string', description: 'Checkpoint name for save, or the checkpoint to restore (name or file name).' },
      path: { type: 'string', description: 'restore: an explicit .aep path inside the workspace (overrides name).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          saved: { type: 'boolean' },
          path: { type: 'string' },
          bytes: { type: 'integer' },
          mode: { type: 'string' },
          checkpoints: { type: 'json' },
          count: { type: 'integer' },
          comps: { type: 'integer' },
          restored: { type: 'string' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = args.action ?? 'save'
      const workspace = bridgeFor(sessionWorkspace(exec))
      const folder = join(statePaths(workspace).root, 'checkpoints')
      if (action === 'list') {
        let names = []
        try {
          names = readdirSync(folder).filter((name) => /\.aep$/iu.test(name))
        } catch {
          names = []
        }
        const rows = names.map((name) => {
          const full = join(folder, name)
          const info = statSync(full)
          return { name, path: full, bytes: info.size, at: new Date(info.mtimeMs).toISOString() }
        }).sort((a, b) => String(b.at).localeCompare(String(a.at)))
        return { action: 'list', checkpoints: rows, count: rows.length, folder }
      }
      if (action === 'save') {
        if (!args.name) throw new Error('save needs a name')
        mkdirSync(folder, { recursive: true })
        const target = join(folder, `${timestamp()}-${sanitizeFilename(args.name)}.aep`)
        const live = await projectState(workspace)
        if (live.file && existsSync(live.file)) {
          const response = await command(workspace, 'checkpoint', { action: 'save', copyOnly: true }, config.timeoutMs)
          if (response.ok !== true) throw new Error(response.error?.message ?? 'checkpoint save failed')
          copyFileSync(response.data?.source ?? live.file, target)
        } else {
          const response = await command(workspace, 'checkpoint', { action: 'save', path: target }, config.timeoutMs)
          if (response.ok !== true) throw new Error(response.error?.message ?? 'checkpoint save failed')
        }
        // keep the newest 20 checkpoints (names start with a sortable stamp)
        try {
          const all = readdirSync(folder).filter((name) => /\.aep$/iu.test(name)).sort().reverse()
          for (const stale of all.slice(20)) rmSync(join(folder, stale), { force: true })
        } catch {
          /* a locked checkpoint is pruned on the next save */
        }
        return { action: 'save', saved: true, path: target, bytes: existsSync(target) ? statSync(target).size : 0, mode: live.file ? 'copy' : 'saveAs' }
      }
      if (action === 'restore') {
        const resolved = args.path
          ? resolveWorkspacePath(args.path, exec, config, { mustExist: true, kind: 'checkpoint' })
          : join(folder, String(args.name ?? ''))
        if (!args.path) {
          if (!args.name) throw new Error('restore needs name or path')
          if (!existsSync(resolved)) throw new Error(`checkpoint not found: ${resolved}`)
        }
        const response = await command(workspace, 'checkpoint', { action: 'restore', path: resolved }, config.timeoutMs)
        if (response.ok !== true) throw new Error(response.error?.message ?? 'checkpoint restore failed')
        updateSession(workspace, { projectFile: resolved })
        return { action: 'restore', restored: resolved, comps: response.data?.comps ?? null }
      }
      throw new Error(`unknown checkpoint action: ${action}`)
    },
  }))

  // ------------------------------------------------------------ ae_find_audio
  const AUDIO_TOKEN_FILE = join(homedir(), '.dsh-ae', 'freesound.token')

  /** The workspace may be the AE folder itself or its parent:
   * find 素材库 where it actually lives instead of appending AE/ twice. */
  function audioLibraryDir(workspace) {
    const direct = join(workspace, '素材库')
    if (existsSync(direct)) return direct
    const nested = join(workspace, 'AE', '素材库')
    if (existsSync(nested)) return nested
    return join(workspace, 'AE', '素材库')
  }

  function audioName(text) {
    const cleaned = String(text ?? '')
      .replace(/[^0-9A-Za-z\u4e00-\u9fff]+/gu, '_')
      .replace(/_+/gu, '_')
      .replace(/^_+|_+$/gu, '')
    return (cleaned || 'sound').slice(0, 40)
  }

  /** 80-bit IEEE extended float used by AIFF COMM chunks. */
  function readExtended80(buffer, pos) {
    const exponent = ((buffer[pos] & 0x7f) << 8) | buffer[pos + 1]
    const sign = (buffer[pos] & 0x80) !== 0 ? -1 : 1
    let mantissa = 0
    for (let i = 0; i < 8; i += 1) mantissa = mantissa * 256 + buffer[pos + 2 + i]
    if (exponent === 0 && mantissa === 0) return 0
    return sign * mantissa * 2 ** (exponent - 16383 - 63)
  }

  /** AIFF/AIFC PCM → 16-bit WAV: AE can be missing the WAV output template. */
  function aiffToWav(aiffPath, wavPath) {
    const buffer = readFileSync(aiffPath)
    if (buffer.toString('ascii', 0, 4) !== 'FORM') throw new Error('not an AIFF file')
    let channels = 1
    let bits = 16
    let sampleRate = 44100
    let data = null
    let offset = 12
    while (offset + 8 <= buffer.length) {
      const id = buffer.toString('ascii', offset, offset + 4)
      const size = buffer.readUInt32BE(offset + 4)
      const body = offset + 8
      if (id === 'COMM') {
        channels = buffer.readUInt16BE(body)
        bits = buffer.readUInt16BE(body + 6)
        sampleRate = Math.round(readExtended80(buffer, body + 8))
      } else if (id === 'SSND') {
        const dataOffset = buffer.readUInt32BE(body)
        data = buffer.subarray(body + 8 + dataOffset, Math.min(buffer.length, body + size))
      }
      offset = body + size + (size % 2)
    }
    if (data === null) throw new Error('AIFF has no SSND chunk')
    const copy = Buffer.from(data)
    const bytesPerSample = Math.max(1, Math.round(bits / 8))
    for (let i = 0; i + bytesPerSample - 1 < copy.length; i += bytesPerSample) {
      for (let a = 0, b = bytesPerSample - 1; a < b; a += 1, b -= 1) {
        const swap = copy[i + a]
        copy[i + a] = copy[i + b]
        copy[i + b] = swap
      }
    }
    const header = Buffer.alloc(44)
    header.write('RIFF', 0, 'ascii')
    header.writeUInt32LE(36 + copy.length, 4)
    header.write('WAVE', 8, 'ascii')
    header.write('fmt ', 12, 'ascii')
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20)
    header.writeUInt16LE(channels, 22)
    header.writeUInt32LE(sampleRate, 24)
    header.writeUInt32LE(sampleRate * channels * bytesPerSample, 28)
    header.writeUInt16LE(channels * bytesPerSample, 32)
    header.writeUInt16LE(bits, 34)
    header.write('data', 36, 'ascii')
    header.writeUInt32LE(copy.length, 40)
    writeFileSync(wavPath, Buffer.concat([header, copy]))
    return { bytes: 44 + copy.length, channels, sampleRate, bits }
  }

  function csvCell(value) {
    const text = String(value ?? '')
    return /[",\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text
  }

  function freesoundToken() {
    const fromEnv = String(process.env.FREESOUND_TOKEN ?? '').trim()
    if (fromEnv) return fromEnv
    try {
      const fromFile = readFileSync(AUDIO_TOKEN_FILE, 'utf8').trim()
      if (fromFile) return fromFile
    } catch {
      /* no token file yet */
    }
    throw new Error(`Freesound token not found: set FREESOUND_TOKEN or write the key to ${AUDIO_TOKEN_FILE}`)
  }

  function licenseMatches(url, mode) {
    const text = String(url ?? '')
    const cc0 = /publicdomain\/zero/iu.test(text)
    const ccBy = /\/licenses\/by\//iu.test(text) && !/nc/iu.test(text)
    if (mode === 'cc0') return cc0
    if (mode === 'cc-by') return ccBy
    return cc0 || ccBy
  }

  tools.push(defineTool({
    name: 'ae_find_audio',
    description: 'Search Freesound for free audio by theme keyword, filter by license (CC0/CC-BY, NC always excluded) and duration, download preview MP3s into AE/素材库/音频/_候选, and append one row per file to 来源记录.csv. Use it before building a comp when the story needs music or sound effects; network free audio is preferred over synthesized.',
    parameters: {
      query: { type: 'string', required: true, description: 'Search terms, e.g. "chinese gong", "fireworks", "taiko drum".' },
      kind: { type: 'string', enum: ['音效', '音乐'], description: 'File name prefix; defaults to 音效.' },
      license: { type: 'string', enum: ['cc0', 'cc-by', 'any'], description: 'License filter; defaults to cc0.' },
      count: { type: 'integer', description: 'How many files to download; defaults to 3.' },
      min_duration: { type: 'number', description: 'Minimum duration in seconds; defaults to 0.' },
      max_duration: { type: 'number', description: 'Maximum duration in seconds; defaults to 120.' },
      folder: { type: 'string', description: 'Destination inside the workspace; defaults to AE/素材库/音频/_候选.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', required: true },
          folder: { type: 'string', required: true },
          count: { type: 'integer', required: true },
          downloaded: { type: 'json', required: true },
          record: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const query = String(args.query ?? '').trim()
      if (query === '') throw new Error('query must be a non-empty search term')
      const kind = args.kind ?? '音效'
      const license = args.license ?? 'cc0'
      const count = Math.max(1, Math.min(20, args.count ?? 3))
      const minDuration = Number(args.min_duration ?? 0)
      const maxDuration = Number(args.max_duration ?? 120)
      if (!(maxDuration > minDuration)) throw new Error('max_duration must be greater than min_duration')
      const token = freesoundToken()
      const workspace = sessionWorkspace(exec)
      const library = audioLibraryDir(workspace)
      const targetFolder = args.folder
        ? resolveWorkspacePath(args.folder, exec, config)
        : join(library, '音频', '_候选')
      mkdirSync(targetFolder, { recursive: true })
      const pageSize = Math.min(150, Math.max(count * 5, 15))
      const search = new URL('https://freesound.org/apiv2/search/text/')
      search.searchParams.set('query', query)
      search.searchParams.set('fields', 'id,name,license,duration,previews,username')
      search.searchParams.set('page_size', String(pageSize))
      search.searchParams.set('token', token)
      const response = await fetch(search, { headers: { 'user-agent': 'DSH-AE-Studio/1.0' } })
      if (!response.ok) throw new Error(`Freesound search failed: HTTP ${response.status}`)
      const payload = await response.json()
      const picked = (Array.isArray(payload.results) ? payload.results : [])
        .filter((row) => {
          const duration = Number(row.duration ?? 0)
          return duration >= minDuration && duration <= maxDuration && licenseMatches(row.license, license)
        })
        .slice(0, count)
      if (picked.length === 0) {
        return {
          query,
          folder: targetFolder,
          count: 0,
          downloaded: [],
          note: `Freesound returned no ${license} result for "${query}" in ${minDuration}-${maxDuration}s. Try fewer keywords, a wider duration range, or license="any".`,
        }
      }
      const record = join(library, '音频', '来源记录.csv')
      mkdirSync(dirname(record), { recursive: true })
      if (!existsSync(record)) {
        writeFileSync(record, 'id,name,license,licenseUrl,durationSec,file,author,source,downloadedAt\n', 'utf8')
      }
      const downloaded = []
      for (const row of picked) {
        const preview = row.previews?.['preview-hq-mp3'] ?? row.previews?.['preview-lq-mp3']
        if (typeof preview !== 'string' || preview === '') continue
        const file = `${kind}_${audioName(row.name)}_${row.id}.mp3`
        const dest = join(targetFolder, file)
        const audio = await fetch(preview, { headers: { 'user-agent': 'DSH-AE-Studio/1.0' } })
        if (!audio.ok) continue
        writeFileSync(dest, Buffer.from(await audio.arrayBuffer()))
        const short = /publicdomain\/zero/iu.test(String(row.license ?? '')) ? 'CC0' : 'CC-BY'
        const line = [
          row.id,
          row.name,
          short,
          row.license,
          Math.round(Number(row.duration ?? 0) * 10) / 10,
          file,
          row.username ?? '',
          'freesound',
          new Date().toISOString(),
        ].map(csvCell).join(',')
        writeFileSync(record, `${line}\n`, { flag: 'a', encoding: 'utf8' })
        downloaded.push({
          id: row.id,
          name: row.name,
          license: short,
          duration: Math.round(Number(row.duration ?? 0) * 10) / 10,
          file,
          author: row.username ?? '',
        })
      }
      if (downloaded.length === 0) {
        return {
          query,
          folder: targetFolder,
          count: 0,
          downloaded: [],
          note: `Freesound matched ${picked.length} file(s) but the preview download failed; retry or pick another query.`,
        }
      }
      return {
        query,
        folder: targetFolder,
        count: downloaded.length,
        downloaded,
        record,
        note: 'CC-BY files need the author in the delivery credits; CC0 files do not.',
      }
    },
  }))

  // ---------------------------------------------------------------- ae_batch
  const registry = new Map(tools.map((tool) => [tool.name, tool]))
  tools.push(defineTool({
    name: 'ae_batch',
    description: 'Run several plugin tools serially in one call (each step is {tool, args}), stopping at the first failure unless stop_on_error=false. Saves round trips when a deliverable needs inspect → apply → verify → preview in a fixed order. ae_batch cannot call itself.',
    parameters: {
      steps: { type: 'json', required: true, description: 'Array of {tool, args} objects, executed in order.' },
      stop_on_error: { type: 'boolean', description: 'Stop at the first failing step. Defaults to true.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer', required: true },
          failed: { type: 'integer', required: true },
          steps: { type: 'json', required: true },
        },
      },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!Array.isArray(args.steps) || args.steps.length === 0) throw new Error('steps must be a non-empty array of {tool, args}')
      if (args.steps.length > 50) throw new Error('a batch is limited to 50 steps')
      const results = []
      let failed = 0
      for (const step of args.steps) {
        const name = step?.tool
        if (typeof name !== 'string' || name === '') {
          results.push({ tool: null, ok: false, error: 'each step needs a tool name' })
          failed += 1
          if (args.stop_on_error !== false) break
          continue
        }
        if (name === 'ae_batch') {
          results.push({ tool: name, ok: false, error: 'ae_batch cannot call itself' })
          failed += 1
          if (args.stop_on_error !== false) break
          continue
        }
        const tool = registry.get(name)
        if (!tool) {
          results.push({ tool: name, ok: false, error: `unknown tool: ${name}` })
          failed += 1
          if (args.stop_on_error !== false) break
          continue
        }
        const started = Date.now()
        try {
          const value = await tool.execute(step.args ?? {}, exec)
          results.push({ tool: name, ok: true, ms: Date.now() - started, result: value })
        } catch (error) {
          failed += 1
          results.push({ tool: name, ok: false, ms: Date.now() - started, error: error instanceof Error ? error.message : String(error) })
          if (args.stop_on_error !== false) break
        }
      }
      return { count: results.length, failed, steps: results }
    },
  }))

  return tools
}

/** The DSH session that issued this tool call (stable for the whole session). */
function callerSession(exec) {
  const id = exec?.agent?.id ?? exec?.agent?.session?.header?.id
  return typeof id === 'string' && id !== '' ? id : 'anonymous'
}

const OWNER_FREE_TOOLS = new Set([
  'ae_find_audio',
  'ae_find_image',
  'ae_find_file',
  'ae_status',
  'ae_logs',
  'ae_check_outlines',
  'ae_diff_frames',
  'ae_inspect',
  'ae_fonts',
  'ae_effects',
  'ae_verify',
  'ae_check_text',
  'ae_comp_check',
  'ae_expression_check',
  'ae_split_layers',
])
const OWNER_STALE_MS = 5 * 60 * 1000

/** One AE, one owner: commands from another live session are refused. */
function assertOwnership(workspace, session, { takeover = false } = {}) {
  const owner = readOwner(workspace)
  const stale = !owner || Date.now() - Number(owner.at ?? 0) > OWNER_STALE_MS
  // A bridge that stopped polling cannot be driving anything: a heartbeat older
  // than 90 s means AE is gone or wedged, so a new session may claim without an
  // explicit takeover (the old owner would only see timeouts).
  let bridgeDead = false
  try {
    bridgeDead = probeBridge(workspace).ageMs > 90_000
  } catch {
    bridgeDead = true
  }
  if (takeover || stale || bridgeDead || owner.session === session) {
    claimOwner(workspace, session, { workspace })
    return
  }
  const short = owner.session.replace(/^session-/u, '').slice(0, 8)
  const age = Math.round((Date.now() - Number(owner.at ?? 0)) / 1000)
  throw new Error(
    `After Effects is owned by another DSH session (${short}…, last command ${age}s ago). ` +
      'Switch back to that session, or call ae_launch with takeover=true to take it over.',
  )
}

/** Wrap a tool with ownership enforcement and one structured event per call. */
function instrument(tool) {
  const execute = tool.execute
  return {
    ...tool,
    async execute(args, exec) {
      const started = Date.now()
      const session = callerSession(exec)
      const workspace = sessionWorkspace(exec)
      try {
        if (!OWNER_FREE_TOOLS.has(tool.name)) {
          assertOwnership(bridgeFor(workspace), session, {
            takeover: tool.name === 'ae_launch' && args?.takeover === true,
          })
        }
        const value = await execute(args, exec)
        logEvent(statePaths(workspace).root, {
          ts: new Date().toISOString(),
          tool: tool.name,
          session,
          ok: true,
          ms: Date.now() - started,
        })
        return value
      } catch (error) {
        const code = classifyError(error)
        logEvent(statePaths(workspace).root, {
          ts: new Date().toISOString(),
          tool: tool.name,
          session,
          ok: false,
          ms: Date.now() - started,
          code,
          message: String(error?.message ?? error).slice(0, 300),
        })
        if (error instanceof Error && !error.message.startsWith('[')) {
          error.message = `[${code}] ${error.message}`
        }
        throw error
      }
    },
  }
}

// ---- colour helpers (WCAG contrast) ----------------------------------------
function srgbToLinear(channel) {
  const value = Math.max(0, Math.min(1, Number(channel) || 0))
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(srgbToLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  const high = Math.max(a, b)
  const low = Math.min(a, b)
  return Number(((high + 0.05) / (low + 0.05)).toFixed(2))
}

// ---- template op builders ---------------------------------------------------
function templateOps(kind, options) {
  const width = Number(options.width ?? 1920)
  const height = Number(options.height ?? 1080)
  const duration = Number(options.duration ?? 5)
  const fps = Number(options.fps ?? 25)
  const name = String(options.name ?? `${kind}_${width}x${height}`)
  const title = String(options.title ?? '标题标题')
  const subtitle = String(options.subtitle ?? 'SUBTITLE LINE')
  const accent = Array.isArray(options.accent) ? options.accent : [0.98, 0.78, 0.3]
  const bg = Array.isArray(options.bg) ? options.bg : [0.043, 0.051, 0.071]
  const font = options.font ? { font: String(options.font) } : {}
  const center = Math.round(height / 2)

  if (kind === 'title') {
    return [
      { kind: 'newComp', name, width, height, duration, fps },
      { kind: 'solid', comp: name, name: 'BG', color: bg },
      { kind: 'shape', comp: name, name: 'Accent', width: Math.round(width * 0.18), height: 8, color: accent, position: [width / 2, center + 80] },
      { kind: 'text', comp: name, name: 'Title', text: title, size: Math.round(height * 0.095), color: [1, 1, 1], position: [width / 2, center - 20], justification: 'center', ...font },
      { kind: 'text', comp: name, name: 'Sub', text: subtitle, size: Math.round(height * 0.03), color: [0.75, 0.78, 0.84], position: [width / 2, center + 130], justification: 'center' },
      { kind: 'keyframes', comp: name, layer: 'Title', property: 'Transform/Opacity', keys: [{ t: 0, v: 0, ease: 'out' }, { t: 0.8, v: 100 }] },
      { kind: 'keyframes', comp: name, layer: 'Title', property: 'Transform/Position', keys: [{ t: 0, v: [width / 2, center + 30], ease: 'out' }, { t: 0.8, v: [width / 2, center - 20] }] },
      { kind: 'keyframes', comp: name, layer: 'Accent', property: 'Transform/Scale', keys: [{ t: 0.3, v: [0, 100], ease: 'out' }, { t: 1.0, v: [100, 100] }] },
    ]
  }
  if (kind === 'lower_third') {
    return [
      { kind: 'newComp', name, width, height, duration, fps },
      { kind: 'solid', comp: name, name: 'Bar', color: bg, width: Math.round(width * 0.42), height: Math.round(height * 0.16), position: [Math.round(width * 0.25), Math.round(height * 0.78)] },
      { kind: 'shape', comp: name, name: 'Accent', width: 10, height: Math.round(height * 0.16), color: accent, position: [Math.round(width * 0.04), Math.round(height * 0.78)] },
      { kind: 'text', comp: name, name: 'Name', text: title, size: Math.round(height * 0.045), color: [1, 1, 1], position: [Math.round(width * 0.08), Math.round(height * 0.75)] },
      { kind: 'text', comp: name, name: 'Role', text: subtitle, size: Math.round(height * 0.025), color: [0.7, 0.74, 0.8], position: [Math.round(width * 0.08), Math.round(height * 0.82)] },
      { kind: 'keyframes', comp: name, layer: 'Bar', property: 'Transform/Opacity', keys: [{ t: 0, v: 0, ease: 'out' }, { t: 0.6, v: 100 }] },
      { kind: 'keyframes', comp: name, layer: 'Name', property: 'Transform/Position', keys: [{ t: 0, v: [Math.round(width * 0.08) - 60, Math.round(height * 0.75)], ease: 'out' }, { t: 0.6, v: [Math.round(width * 0.08), Math.round(height * 0.75)] }] },
    ]
  }
  if (kind === 'end_card') {
    return [
      { kind: 'newComp', name, width, height, duration, fps },
      { kind: 'solid', comp: name, name: 'BG', color: bg },
      { kind: 'text', comp: name, name: 'End', text: title, size: Math.round(height * 0.08), color: [1, 1, 1], position: [width / 2, center], justification: 'center', ...font },
      { kind: 'shape', comp: name, name: 'Accent', width: Math.round(width * 0.12), height: 6, color: accent, position: [width / 2, center + Math.round(height * 0.09)] },
      { kind: 'text', comp: name, name: 'Note', text: subtitle, size: Math.round(height * 0.024), color: [0.65, 0.69, 0.76], position: [width / 2, center + Math.round(height * 0.14)], justification: 'center' },
      { kind: 'keyframes', comp: name, layer: 'End', property: 'Transform/Opacity', keys: [{ t: 0, v: 0, ease: 'out' }, { t: 0.9, v: 100 }] },
    ]
  }
  if (kind === 'logo_reveal') {
    const markSize = Math.round(height * 0.16)
    return [
      { kind: 'newComp', name, width, height, duration, fps },
      { kind: 'solid', comp: name, name: 'BG', color: bg },
      { kind: 'shape', comp: name, name: 'Mark', width: markSize, height: markSize, roundness: markSize / 2, color: accent, position: [width / 2, center - Math.round(height * 0.05)] },
      { kind: 'text', comp: name, name: 'Word', text: title, size: Math.round(height * 0.11), color: [1, 1, 1], position: [width / 2, center + Math.round(height * 0.11)], justification: 'center', ...font },
      { kind: 'text', comp: name, name: 'Tagline', text: subtitle, size: Math.round(height * 0.022), color: [0.72, 0.76, 0.84], position: [width / 2, center + Math.round(height * 0.19)], justification: 'center' },
      { kind: 'keyframes', comp: name, layer: 'Mark', property: 'Transform/Scale', keys: [{ t: 0.1, v: [0, 0] }, { t: 0.9, v: [100, 100], ease: 'out' }] },
      { kind: 'keyframes', comp: name, layer: 'Mark', property: 'Transform/Opacity', keys: [{ t: 0, v: 0 }, { t: 0.35, v: 100 }] },
      { kind: 'keyframes', comp: name, layer: 'Word', property: 'Transform/Opacity', keys: [{ t: 0.7, v: 0, ease: 'out' }, { t: 1.4, v: 100 }] },
      { kind: 'keyframes', comp: name, layer: 'Word', property: 'Transform/Position', keys: [{ t: 0.7, v: [width / 2, center + Math.round(height * 0.15)], ease: 'out' }, { t: 1.4, v: [width / 2, center + Math.round(height * 0.11)] }] },
      { kind: 'keyframes', comp: name, layer: 'Tagline', property: 'Transform/Opacity', keys: [{ t: 1.2, v: 0 }, { t: 1.9, v: 100 }] },
      { kind: 'marker', comp: name, time: 2.2, comment: 'hold' },
    ]
  }
  throw new Error(`unknown template: ${kind}`)
}

// ---- expression presets -----------------------------------------------------
function expressionFor(preset, params = {}) {
  const num = (key, fallback) => {
    const value = Number(params[key] ?? fallback)
    if (!Number.isFinite(value)) throw new Error(`params.${key} must be a number`)
    return value
  }
  if (preset === 'wiggle') return `wiggle(${num('freq', 2)}, ${num('amp', 30)})`
  if (preset === 'loop') return `loopOut("${String(params.type ?? 'cycle')}")`
  if (preset === 'pulse') return `value + ${num('amp', 20)} * Math.sin(time * 2 * Math.PI * ${num('speed', 1)})`
  if (preset === 'flicker') {
    const min = num('min', 0.7)
    return `value * (${min} + ${(1 - min).toFixed(3)} * Math.random())`
  }
  if (preset === 'spin') return `time * ${num('speed', 90)}`
  if (preset === 'bounce') return `var t = time * ${num('speed', 1)}; value + ${num('amp', 40)} * Math.abs(Math.sin(t * Math.PI)) * Math.exp(-t * ${num('decay', 0.6)})`
  if (preset === 'fade') return `linear(time, inPoint, inPoint + ${num('dur', 0.6)}, 0, 100)`
  throw new Error(`unknown expression preset: ${preset}`)
}

export function apply(ctx, config) {
  setStateDir(config?.stateDir ?? '')
  pruneBridgeQueuesIfAny()
  registerSkills(ctx, config)
  for (const tool of createTools(config)) ctx.tools.register(instrument(tool))
}

function pruneBridgeQueuesIfAny() {
  // best-effort cleanup of stale bridge results for the current directory
  try {
    const cwd = process.cwd()
    if (existsSync(statePaths(cwd).bridge)) pruneBridgeQueues(cwd)
  } catch {
    /* ignore */
  }
}

export const internals = {
  createTools,
  sessionWorkspace,
  resolveWorkspacePath,
  backupProject,
  pruneBackups,
  errorHint,
  PACKAGE_ROOT,
  SKILL_ROOT,
}
