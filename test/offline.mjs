// Offline suite: no After Effects, no DSH runtime.
//
//   node --import ./test/stubs/register.mjs test/offline.mjs
//
// The stubs register `@deepseek-ai/dsh-tools` and `@deepseek-ai/schemastery`
// only inside this test process, so the plugin directory stays clean and a
// real DSH load never resolves to a fake defineTool/Schema.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG = dirname(HERE)
const TMP = join(tmpdir(), 'dsh-ae-offline')

const CONFIG = {
  aeExecutable: '',
  stateDir: join(tmpdir(), 'dsh-ae-offline-state'),
  pollMs: 100,
  timeoutMs: 5000,
  launchTimeoutMs: 5000,
  renderTimeoutMs: 5000,
  maxOutputChars: 20000,
  restrictToWorkspace: true,
  registerSkill: true,
  backupOnApply: true,
}

const plugin = await import(`../index.js?offline=${Date.now()}`)
const tools = new Map()
const skills = new Map()
plugin.apply({
  tools: {
    register(tool) {
      tools.set(tool.name, tool)
    },
  },
  skills: {
    register(def) {
      skills.set(def.name, def)
    },
  },
}, CONFIG)

// ---- 1. tool surface --------------------------------------------------------
const EXPECTED = [
  'ae_apply', 'ae_audio_markers', 'ae_backup', 'ae_check_outlines', 'ae_check_text',
  'ae_collect', 'ae_contact_sheet', 'ae_diff_frames', 'ae_dry_run', 'ae_export_formats',
  'ae_fonts', 'ae_import', 'ae_inspect', 'ae_launch', 'ae_logs', 'ae_open',
  'ae_preflight', 'ae_preview', 'ae_probe_media', 'ae_quit', 'ae_reformat', 'ae_render',
  'ae_render_batch', 'ae_rescue', 'ae_run_jsx', 'ae_save', 'ae_status', 'ae_subtitles',
  'ae_template', 'ae_templates', 'ae_transition', 'ae_parallax', 'ae_grade', 'ae_duck',
  'ae_effects', 'ae_apply_preset', 'ae_expression_preset', 'ae_text_box', 'ae_trim_paths',
  'ae_explode', 'ae_beat_map', 'ae_mask_path', 'ae_keyframe_ops', 'ae_expression_check', 'ae_comp_check',
  'ae_3d', 'ae_text_animator', 'ae_path', 'ae_shape_operator',
  'ae_render_queue', 'ae_footage_ops', 'ae_project_ops',
  'ae_speed_ramp', 'ae_organize',
  'ae_sfx', 'ae_undo', 'ae_verify',
  'ae_split_layers',
  'ae_time', 'ae_markers', 'ae_layer_ops', 'ae_effect_ops', 'ae_comp_ops', 'ae_mogrt', 'ae_batch',
  'ae_text_style', 'ae_checkpoint', 'ae_find_audio', 'ae_find_image', 'ae_audio_wav', 'ae_layer_map', 'ae_find_file',
]
assert.deepEqual([...tools.keys()].sort(), [...EXPECTED].sort(), 'unexpected tool surface')
assert.equal(skills.size, 1, 'exactly one bundled skill')
assert.ok(skills.get('ae-studio'), 'skill ae-studio must be registered')
for (const tool of tools.values()) {
  assert.equal(typeof tool.execute, 'function', `${tool.name} has no execute()`)
  assert.equal(typeof tool.name, 'string')
  assert.equal(typeof tool.description, 'string')
}

// ---- 2. AE-side template integrity -----------------------------------------
const template = readFileSync(join(PKG, 'lib', 'ae-bootstrap.jsx'), 'utf8')
for (const placeholder of ['@@BRIDGE_DIR@@', '@@SESSION@@', '@@GENERATION@@', '@@POLL_MS@@']) {
  assert.ok(template.includes(placeholder), `bootstrap template lost ${placeholder}`)
}
for (const op of ['ping', 'status', 'inspect', 'apply', 'eval', 'save', 'open', 'preview',
  'assets', 'undo', 'contact', 'templates', 'preflight', 'verify', 'subtitles', 'reformat']) {
  assert.ok(template.includes(`op === "${op}"`), `bootstrap template lost op "${op}"`)
}

// ---- 3. ae_status without AE: a report, not a throw ------------------------
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
const exec = { agent: { session: { header: { cwd: TMP } } } }
try {
  const status = await tools.get('ae_status').execute({}, exec)
  assert.equal(status.available, false, 'no AE running: available must be false')
  assert.equal(typeof status.hint, 'string')
  assert.ok(status.hint.length > 0, 'hint must explain what to do next')
  assert.equal(typeof status.bridge, 'object')
  assert.equal(typeof status.runtime, 'object')

  // ---- 4. workspace guard --------------------------------------------------
  await assert.rejects(
    () => tools.get('ae_save').execute({ path: 'C:\\Windows\\Temp\\escape.aep' }, exec),
    /inside the dsh session workspace/u,
  )
  // ---- 5. bad args are rejected before touching AE -------------------------
  await assert.rejects(() => tools.get('ae_apply').execute({ ops: 'not-an-array' }, exec))
  await assert.rejects(() => tools.get('ae_run_jsx').execute({ code: '' }, exec))

  // ---- 5b. structured event log --------------------------------------------
  const logs = await tools.get('ae_logs').execute({ limit: 20 }, exec)
  assert.ok(logs.count >= 2, 'tool calls must be logged')
  assert.ok(logs.events.some((row) => row.ok === true && row.tool === 'ae_status'), 'successes are logged')
  const failure = logs.events.find((row) => row.ok === false)
  assert.ok(failure, 'failures are logged')
  assert.equal(failure.code, 'PATH_OUTSIDE_WORKSPACE', JSON.stringify(failure))
} finally {
  rmSync(TMP, { recursive: true, force: true })
}

// ---- 6. bridge lib exports the helpers index.js imports --------------------
const bridge = await import('../lib/ae-bridge.js')
for (const name of ['ensureBridgeDirs', 'injectBootstrap', 'isBridgeAlive', 'killBridge',
  'launchBridge', 'probeBridge', 'pruneBridgeQueues', 'readHeartbeat', 'readSession',
  'resolveAeRuntime', 'sendCommand', 'setStateDir', 'statePaths', 'tailLog', 'writeBootstrap']) {
  assert.equal(typeof bridge[name], 'function', `lib/ae-bridge.js lost ${name}()`)
}

// ---- 7. state dir layout ---------------------------------------------------
bridge.setStateDir('AE/.state')
const relativeLayout = bridge.statePaths('X:\\ws')
assert.equal(relativeLayout.bridge, 'X:\\ws\\AE\\.state\\bridge')
assert.equal(relativeLayout.backups, 'X:\\ws\\AE\\.state\\backups')

bridge.setStateDir('')
const shared = bridge.statePaths('X:\\ws')
assert.equal(shared.root, join(homedir(), '.dsh-ae'), 'empty stateDir must be the shared user-level bridge')
assert.equal(shared.bridge, join(homedir(), '.dsh-ae', 'bridge'))

const absState = join(tmpdir(), 'dsh-ae-abs-state')
bridge.setStateDir(absState)
assert.equal(bridge.statePaths('X:\\ws').bridge, join(absState, 'bridge'))

// ownership: last claim wins, and readOwner survives a reload
rmSync(absState, { recursive: true, force: true })
assert.equal(bridge.readOwner('X:\\ws'), null)
assert.equal(bridge.claimOwner('X:\\ws', 'session-A', { workspace: 'X:\\ws' }), null)
assert.equal(bridge.readOwner('X:\\ws').session, 'session-A')
bridge.claimOwner('X:\\ws', 'session-B', {})
assert.equal(bridge.readOwner('X:\\ws').session, 'session-B')
rmSync(absState, { recursive: true, force: true })
bridge.setStateDir('AE/.state')

// ---- 8. backup retention ---------------------------------------------------
const WS = join(tmpdir(), 'dsh-ae-prune')
rmSync(WS, { recursive: true, force: true })
const backupDir = join(WS, 'AE', '.state', 'backups')
mkdirSync(backupDir, { recursive: true })
const stamps = ['20261201-010101', '20261202-020202', '20261203-030303', '20261204-040404', '20261205-050505']
for (const stamp of stamps) writeFileSync(join(backupDir, `${stamp}-apply-x.aep`), 'x')
assert.equal(plugin.internals.pruneBackups(WS, 3), 2, 'prune must remove the two oldest')
assert.deepEqual(readdirSync(backupDir).sort(), [
  '20261203-030303-apply-x.aep',
  '20261204-040404-apply-x.aep',
  '20261205-050505-apply-x.aep',
])
assert.equal(plugin.internals.pruneBackups(WS, 0), 0, 'keep=0 must keep every backup')
assert.equal(plugin.internals.pruneBackups(WS, 30), 0)
rmSync(WS, { recursive: true, force: true })
rmSync(CONFIG.stateDir, { recursive: true, force: true })

// ---- 9. PNG codec + pixel diff --------------------------------------------
const { encodePng, decodePng, diffPixels } = await import('../lib/png-diff.js')
const W = 4
const H = 3
const rgba = Buffer.alloc(W * H * 4, 0)
for (let i = 0; i < W * H; i += 1) {
  rgba[i * 4] = i * 10
  rgba[i * 4 + 1] = 20
  rgba[i * 4 + 2] = 30
  rgba[i * 4 + 3] = 255
}
const encoded = encodePng(W, H, rgba)
const decoded = decodePng(encoded)
assert.equal(decoded.width, W)
assert.equal(decoded.height, H)
assert.deepEqual([...decoded.pixels], [...rgba], 'PNG round trip must be lossless')
assert.equal(diffPixels(decoded, decoded).changedPixels, 0)
const altered = Buffer.from(rgba)
altered[0] = 255
const delta = diffPixels(decoded, decodePng(encodePng(W, H, altered)), { threshold: 8 })
assert.equal(delta.changedPixels, 1, 'one modified pixel must be reported')
assert.ok(delta.meanDelta > 0 && delta.bbox !== null)

// ---- 10. Illustrator live-text heuristic ----------------------------------
const { scanIllustrator } = await import('../lib/ai-outline-check.js')
const { deflateSync } = await import('node:zlib')
const textStream = deflateSync(Buffer.from('BT /F1 12 Tf (Hi) Tj ET'))
const livePdf = Buffer.concat([
  Buffer.from('%PDF-1.5\n1 0 obj << /Type /Font /BaseFont /SimSun /Length 1 /Filter /FlateDecode >> endobj\n', 'latin1'),
  Buffer.from('stream\n', 'latin1'),
  textStream,
  Buffer.from('\nendstream\n', 'latin1'),
])
const live = scanIllustrator(livePdf)
assert.equal(live.hasTextOperators, true)
assert.equal(live.verdict, 'live-text-likely')
assert.ok(live.fonts.includes('SimSun'))
const plain = scanIllustrator(Buffer.from('%PDF-1.5\n1 0 obj << /Type /Page >> endobj\n', 'latin1'))
assert.equal(plain.verdict, 'outlined-or-no-text')

// ---- 11. mailbox sweep -----------------------------------------------------
const sweepWs = join(tmpdir(), 'dsh-ae-sweep')
const sweepState = join(tmpdir(), 'dsh-ae-sweep-state')
rmSync(sweepWs, { recursive: true, force: true })
rmSync(sweepState, { recursive: true, force: true })
bridge.setStateDir(sweepState)
const mailbox = bridge.ensureBridgeDirs(sweepWs)
const staleCmd = join(mailbox.inbox, 'cmd-stale.json')
const freshCmd = join(mailbox.inbox, 'cmd-fresh.json')
writeFileSync(staleCmd, '{}')
writeFileSync(freshCmd, '{}')
const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
utimesSync(staleCmd, twoHoursAgo, twoHoursAgo)
assert.equal(bridge.sweepBridge(sweepWs, { force: true }), 1, 'one stale command must be removed')
assert.equal(existsSync(staleCmd), false)
assert.equal(existsSync(freshCmd), true)
rmSync(sweepWs, { recursive: true, force: true })
rmSync(sweepState, { recursive: true, force: true })
bridge.setStateDir('AE/.state')

// ---- 12. WAV peak detection ------------------------------------------------
const { detectPeaks } = await import('../lib/wav-peaks.js')
const makeWav = (samples, sampleRate) => {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((value, index) => data.writeInt16LE(Math.round(value * 32767), index * 2))
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}
const rate = 8000
const samples = [
  ...new Array(1600).fill(0),
  ...new Array(800).fill(0.9),
  ...new Array(800).fill(0),
  ...new Array(800).fill(0.8),
]
const wav = makeWav(samples, rate)
const analysis = detectPeaks(wav, { threshold: 0.5, minGapSeconds: 0.1 })
assert.equal(analysis.sampleRate, rate)
assert.equal(analysis.channels, 1)
assert.equal(analysis.peaks.length, 2, `expected 2 peaks, got ${JSON.stringify(analysis.peaks)}`)
assert.ok(analysis.peaks[0] > 0.15 && analysis.peaks[0] < 0.35)

// ---- 13. object-level artwork splitter (offline contract) ------------------
const splitScript = readFileSync(join(PKG, 'lib', 'ai-split.jsx'), 'utf8')
for (const marker of ['@@CFG@@', '@@RESULT@@']) {
  assert.ok(splitScript.includes(marker), `lib/ai-split.jsx lost ${marker}`)
}
// Illustrator's ExtendScript is ES3 too: JSON would throw inside Illustrator.
assert.equal(/JSON\.(stringify|parse)/u.test(splitScript), false, 'ai-split.jsx must not call JSON')
const splitLib = await import('../lib/illustrator-run.js')
assert.equal(typeof splitLib.detectIllustrator, 'function')
assert.equal(typeof splitLib.splitArtworkLayers, 'function')

const SPLIT_WS = join(tmpdir(), 'dsh-ae-split')
rmSync(SPLIT_WS, { recursive: true, force: true })
mkdirSync(SPLIT_WS, { recursive: true })
const splitExec = { agent: { session: { header: { cwd: SPLIT_WS } } } }
const splitTool = tools.get('ae_split_layers')
writeFileSync(join(SPLIT_WS, 'art.png'), 'not artwork')
writeFileSync(join(SPLIT_WS, 'art.ai'), 'fake artwork')
// Everything below must be refused before Illustrator is ever started.
await assert.rejects(
  () => splitTool.execute({ path: 'art.png' }, splitExec),
  /must be an \.ai or \.eps file/u,
  'a non-vector file must be refused up front',
)
await assert.rejects(
  () => splitTool.execute({ path: 'missing.ai' }, splitExec),
  /does not exist/u,
  'a missing file must be refused up front',
)
await assert.rejects(
  () => splitTool.execute({ path: 'art.ai', depth: 9 }, splitExec),
  /depth must be an integer between 1 and 5/u,
)
await assert.rejects(
  () => splitTool.execute({ path: 'art.ai', output: 'art.ai' }, splitExec),
  /must be a different file than path/u,
  'the original artwork must never be overwritten',
)
rmSync(SPLIT_WS, { recursive: true, force: true })

// ---- 14. batch / switch guards (no AE needed: they fail before the bridge) ---
const batch = tools.get('ae_batch')
await assert.rejects(() => batch.execute({ steps: [] }, exec), /non-empty array/u)
await assert.rejects(() => batch.execute({ steps: 'x' }, exec), /non-empty array/u)
const batchRun = await batch.execute({ steps: [{ tool: 'ae_status' }, { tool: 'no_such_tool' }] }, exec)
assert.equal(batchRun.count, 2)
assert.equal(batchRun.failed, 1, JSON.stringify(batchRun.steps))
assert.equal(batchRun.steps[0].ok, true)
assert.match(String(batchRun.steps[1].error), /unknown tool/u)
const batchSelf = await batch.execute({ steps: [{ tool: 'ae_batch', args: { steps: [{ tool: 'ae_status' }] } }] }, exec)
assert.equal(batchSelf.failed, 1)
assert.match(String(batchSelf.steps[0].error), /cannot call itself/u)

// ---- 14e. file search guard (pure host, no AE) ---
const findFile = tools.get('ae_find_file')
await assert.rejects(() => findFile.execute({}, exec), /non-empty substring/u)
mkdirSync(TMP, { recursive: true }); writeFileSync(join(TMP, 'target-probe.txt'), 'x')
const found = await findFile.execute({ name: 'target-probe', limit: 5 }, exec)
assert.ok(found.count >= 1, JSON.stringify(found))
// ---- 14c. audio conversion guard (no AE needed: path validation first)
const audioWav = tools.get('ae_audio_wav')
await assert.rejects(() => audioWav.execute({}, exec), /audio must be a non-empty string/u)

// ---- 14b. audio search guards (no network needed: they fail before fetch) ---
const findAudio = tools.get('ae_find_audio')
await assert.rejects(() => findAudio.execute({}, exec), /non-empty search term/u)
await assert.rejects(
  () => findAudio.execute({ query: 'gong', min_duration: 10, max_duration: 5 }, exec),
  /max_duration must be greater/u,
)

const layerOps = tools.get('ae_layer_ops')
await assert.rejects(
  () => layerOps.execute({ comp: 'X', layer: 'L', action: 'switch' }, exec),
  /needs a switches object/u,
)
await assert.rejects(
  () => layerOps.execute({ comp: 'X', layer: 'L', action: 'reorder' }, exec),
  /needs before, after or index/u,
)
const effectOps = tools.get('ae_effect_ops')
await assert.rejects(
  () => effectOps.execute({ comp: 'X', layer: 'L', action: 'set', effect: 'Glow' }, exec),
  /needs param and value/u,
)
const mogrt = tools.get('ae_mogrt')
await assert.rejects(() => mogrt.execute({ comp: 'X', action: 'export' }, exec), /needs a path/u)
await assert.rejects(() => mogrt.execute({ comp: 'X', action: 'add' }, exec), /needs layer and property/u)

const pathTool = tools.get('ae_path')
await assert.rejects(() => pathTool.execute({ comp: 'X', action: 'get' }, exec), /needs layer/u)
await assert.rejects(() => pathTool.execute({ comp: 'X', action: 'set', layer: 'L' }, exec), /needs points/u)
await assert.rejects(() => pathTool.execute({ comp: 'X', action: 'create', points: [[0, 0]] }, exec), /at least 2 vertices/u)
const textStyle = tools.get('ae_text_style')
await assert.rejects(() => textStyle.execute({ comp: 'X', layer: 'T' }, exec), /needs at least one of/u)
const checkpoint = tools.get('ae_checkpoint')
await assert.rejects(() => checkpoint.execute({ action: 'save' }, exec), /save needs a name/u)
await assert.rejects(() => checkpoint.execute({ action: 'restore' }, exec), /restore needs name or path/u)
const projectOps = tools.get('ae_project_ops')
await assert.rejects(
  () => projectOps.execute({ action: 'replace-font', find: 'A' }, exec),
  /needs find and replace/u,
)

assert.ok(existsSync(join(PKG, 'cordis.patch.yml')), 'cordis.patch.yml missing')
console.log(`OFFLINE OK: ${tools.size} tools, ${skills.size} skill, template ops + bridge exports verified`)
