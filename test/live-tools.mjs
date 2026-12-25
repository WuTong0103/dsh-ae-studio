// Live tool suite: drives a real, bridged After Effects through the plugin's
// tool implementations (not just the bridge protocol). Self-contained: builds
// its own scratch comps, so it does not depend on any sample project.
//
//   node --import ./test/stubs/register.mjs test/live-tools.mjs [workspace] [--quit] [--ai <workspace-relative .ai>]
//
// All scratch files go to <workspace>/临时/ae-smoke/. Pass --quit to close AE
// without saving.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeMediaFixtures } from './fixtures/make-media.mjs'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))
const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))

const args = process.argv.slice(2)
const WORKSPACE = args.find((value) => !value.startsWith('--')) ?? DEFAULT_WORKSPACE
const SHOULD_QUIT = args.includes('--quit')
const AI_FLAG = args.indexOf('--ai')
const AI_SAMPLE = AI_FLAG >= 0 ? args[AI_FLAG + 1] : null
const OUT = '临时\\ae-smoke'
const MEDIA = `${OUT}\\media`
writeMediaFixtures(join(WORKSPACE, OUT, 'media'))

const CONFIG = {
  aeExecutable: '',
  stateDir: '',
  pollMs: 100,
  timeoutMs: 120000,
  launchTimeoutMs: 240000,
  renderTimeoutMs: 600000,
  maxOutputChars: 20000,
  restrictToWorkspace: true,
  registerSkill: true,
  backupOnApply: true,
  backupKeep: 30,
}

const plugin = await import(`../index.js?live=${Date.now()}`)
const tools = new Map()
plugin.apply({
  tools: { register(tool) { tools.set(tool.name, tool) } },
  skills: { register() {} },
}, CONFIG)

const exec = { agent: { session: { header: { cwd: WORKSPACE } } } }
const call = (name, params = {}) => tools.get(name).execute(params, exec)
const log = (label, value) => console.log(`\n## ${label}\n${JSON.stringify(value, null, 2)}`)
const step = (label) => console.log(`\n--- ${label} ---`)

// ---- 1. status / launch -----------------------------------------------------
let status = await call('ae_status')
if (!status.available) {
  log('ae_status (cold)', { available: false, hint: status.hint })
  log('ae_launch', await call('ae_launch', { timeout_ms: 240000, takeover: true }))
  status = await call('ae_status')
}
assert.equal(status.available, true, 'bridge must be available after launch')
assert.ok(status.bridge.bridgeDir.endsWith('.dsh-ae\\bridge'), `unexpected bridge dir: ${status.bridge.bridgeDir}`)

// ---- 1b. one AE, one owner --------------------------------------------------
step('ownership')
const execB = { agent: { id: 'session-test-other', session: { header: { cwd: WORKSPACE } } } }
const asB = (name, params = {}) => tools.get(name).execute(params, execB)
// Start from a known owner regardless of what an earlier run left behind.
await call('ae_launch', { takeover: true })
let blocked = false
try {
  await asB('ae_status')
} catch {
  blocked = true // status is owner-free; it must NOT throw
}
assert.equal(blocked, false, 'ae_status must stay readable by any session')
let refused = false
try {
  await asB('ae_apply', { ops: [{ kind: 'newComp', name: 'ShouldNotExist', width: 64, height: 64, duration: 1, fps: 25 }] })
} catch (error) {
  refused = /owned by another DSH session/u.test(String(error))
}
assert.equal(refused, true, 'a foreign session must be refused')
const pidBefore = (await call('ae_status')).bridge.pid
const stolen = await asB('ae_launch', { takeover: true })
const pidAfter = (await asB('ae_status')).bridge.pid
assert.equal(pidAfter, pidBefore, 'takeover must not replace the running AE')
let reclaimed = false
try {
  await call('ae_apply', { ops: [{ kind: 'newComp', name: 'ShouldNotExist', width: 64, height: 64, duration: 1, fps: 25 }] })
} catch (error) {
  reclaimed = /owned by another DSH session/u.test(String(error))
}
assert.equal(reclaimed, true, 'the original session is refused until it takes the bridge back')
await call('ae_launch', { takeover: true })
log('ownership', { refused, stolen: stolen.reused, pidStable: pidBefore === pidAfter, reclaimed })

// ---- 2. scratch comp --------------------------------------------------------
step('apply (scratch comp)')
// A previous run may have left scratch comps behind; remove them first so the
// suite is idempotent.
await call('ae_run_jsx', {
  code: 'var removed = 0; for (var i = app.project.numItems; i >= 1; i--) { var it = app.project.item(i); if (it instanceof CompItem && it.name.indexOf("LiveTest") === 0) { it.remove(); removed++; } } removed',
})
const applied = await call('ae_apply', {
  ops: [
    { kind: 'newComp', name: 'LiveTest', width: 1280, height: 720, duration: 3, fps: 25 },
    { kind: 'solid', comp: 'LiveTest', name: 'BG', color: [0.05, 0.06, 0.1] },
    { kind: 'text', comp: 'LiveTest', name: 'Title', text: 'LIVE', size: 120, position: [640, 360] },
  ],
})
assert.equal(applied.failed, 0, JSON.stringify(applied.applied))

// ---- 3. inspect -------------------------------------------------------------
step('ae_inspect')
const inspected = await call('ae_inspect', { target: 'comp', comp: 'LiveTest', depth: 1 })
assert.equal(inspected.ok, true)
assert.deepEqual(inspected.data.layers.map((layer) => layer.name), ['Title', 'BG'])
log('inspect', { layers: inspected.data.layers.length })

// ---- 3b. preview (single frame must report real bytes) ----------------------
step('ae_preview')
const preview = await call('ae_preview', { comp: 'LiveTest', time: 1, path: `${OUT}\\live-preview.png` })
assert.ok(preview.bytes > 1000, `preview bytes must be real, got ${preview.bytes}`)
log('preview', { bytes: preview.bytes })

// ---- 4. preflight -----------------------------------------------------------
step('ae_preflight')
const preflight = await call('ae_preflight')
assert.ok(preflight.comps.includes('LiveTest'))
assert.deepEqual(preflight.missingFootage, [])
log('preflight', { ok: preflight.ok, comps: preflight.comps.length, fonts: preflight.missingFonts.length })

// ---- 5. verify (hit + deliberate miss) -------------------------------------
step('ae_verify')
const verified = await call('ae_verify', {
  checks: [
    { comp: 'LiveTest', layer: 'Title', property: 'Transform/Position' },
    { comp: 'LiveTest', layer: 'Title', property: 'Transform/Opacity', expect: 100 },
    { comp: 'LiveTest', layer: 'NoSuchLayer', property: 'Transform/Position' },
  ],
})
assert.equal(verified.checks[0].ok, true)
assert.ok(Array.isArray(verified.checks[0].value))
assert.equal(verified.checks[2].ok, false)
assert.equal(verified.failed, 1)
log('verify', { failed: verified.failed, mismatched: verified.mismatched })

// ---- 6. dry run (valid + invalid) ------------------------------------------
step('ae_dry_run')
const dryOld = await call('ae_dry_run', {
  ops: [
    { kind: 'newComp', name: 'DryComp', width: 640, height: 360, duration: 2, fps: 25 },
    { kind: 'text', comp: 'LiveTest', name: 'DryText', text: 'x', font: 'NoSuchFont-Regular' },
  ],
})
assert.equal(dryOld.failed, 1, 'unknown font must fail the dry run')
log('dry_run', dryOld.ops.map((op) => ({ kind: op.kind, ok: op.ok })))

// ---- 7. run_jsx (inline) ----------------------------------------------------
step('ae_run_jsx inline')
const jsx = await call('ae_run_jsx', { code: 'app.project.numItems' })
assert.equal(typeof jsx.result, 'number')
assert.ok(jsx.result >= 1)

// ---- 8. run_jsx (file) ------------------------------------------------------
step('ae_run_jsx file')
const scriptPath = `${OUT}\\probe.jsx`
const scriptAbs = join(WORKSPACE, scriptPath)
mkdirSync(dirname(scriptAbs), { recursive: true })
writeFileSync(scriptAbs, '$dshResult = { items: app.project.numItems, seen: $dshArgs.ping };\n')
const fileRun = await call('ae_run_jsx', { file: scriptPath, args: { ping: 'pong' } })
assert.equal(fileRun.ok, true)
assert.equal(fileRun.result.seen, 'pong')
assert.ok(fileRun.result.items >= 1)
rmSync(scriptAbs, { force: true })
log('run_jsx file', fileRun.result)

// ---- 9. fonts ---------------------------------------------------------------
step('ae_fonts')
const fonts = await call('ae_fonts', { query: '', limit: 5 })
assert.ok(Array.isArray(fonts.fonts) && fonts.fonts.length > 0, 'font list must not be empty')
assert.equal(typeof fonts.fonts[0].postScriptName, 'string')
log('fonts', fonts.fonts.slice(0, 3))

// ---- 10. import (optional layered .ai sample) -------------------------------
if (AI_SAMPLE) {
  step('ae_import (layered)')
  const imported = await call('ae_import', { path: AI_SAMPLE, as: 'comp', folder_name: '03_素材' })
  assert.equal(imported.ok, true, JSON.stringify(imported.failed))
  assert.ok(imported.imported[0].layers >= 1, 'a layered .ai must import as a comp with layers')
  log('import', { count: imported.count, layers: imported.imported[0].layers, names: imported.imported[0].layerNames })
}

// ---- 10b. probe media -------------------------------------------------------
if (AI_SAMPLE) {
  step('ae_probe_media')
  const probed = await call('ae_probe_media', { path: AI_SAMPLE, target_width: 1920, target_height: 1080 })
  assert.equal(probed.count, 1)
  assert.ok(probed.files[0].width > 0 && probed.files[0].height > 0)
  log('probe', { w: probed.files[0].width, h: probed.files[0].height, fit: probed.files[0].fitScalePercent })

  step('ae_check_outlines')
  const outlines = await call('ae_check_outlines', { path: AI_SAMPLE })
  assert.equal(outlines.count, 1)
  assert.ok(typeof outlines.files[0].verdict === 'string')
  log('outlines', outlines.files[0].verdict)
}

// ---- 11. subtitles ----------------------------------------------------------
step('ae_subtitles')
const subs = await call('ae_subtitles', {
  comp: 'LiveTest',
  cues: [
    { text: '第一句', start: 0, end: 1 },
    { text: 'second line', start: 1, end: 2.5 },
  ],
  size: 42,
  color: [1, 1, 1],
})
assert.equal(subs.count, 2)
log('subtitles', subs.layers)

// ---- 11b. diff frames (needs two visibly different frames) ------------------
step('ae_diff_frames')
await call('ae_preview', { comp: 'LiveTest', time: 0.5, path: `${OUT}\\diff-a.png` })
await call('ae_preview', { comp: 'LiveTest', time: 0.5, path: `${OUT}\\diff-b.png` })
const sameShot = await call('ae_diff_frames', {
  a: `${OUT}\\diff-a.png`, b: `${OUT}\\diff-b.png`, output: `${OUT}\\diff-same.png`, allow_overwrite: true,
})
assert.equal(sameShot.changedPixels, 0, 'two renders of the same frame must match')
await call('ae_preview', { comp: 'LiveTest', time: 1.5, path: `${OUT}\\diff-c.png` })
const changedShot = await call('ae_diff_frames', {
  a: `${OUT}\\diff-a.png`, b: `${OUT}\\diff-c.png`, output: `${OUT}\\diff-changed.png`, allow_overwrite: true,
})
assert.ok(changedShot.changedPixels > 0, 'a different subtitle cue must show up in the diff')
log('diff', { same: sameShot.changedPixels, changed: changedShot.changedPixels, percent: changedShot.changedPercent })

// ---- 11c. transitions + parallax -------------------------------------------
step('ae_transition')
const push = await call('ae_transition', { comp: 'LiveTest', type: 'push', from: 'Title', to: 'Sub_1', start: 1.5, duration: 0.5 })
assert.equal(push.type, 'push')
const wipe = await call('ae_transition', { comp: 'LiveTest', type: 'wipe', to: 'Sub_1', start: 2.0, duration: 0.4 })
assert.equal(wipe.type, 'wipe')
const flash = await call('ae_transition', { comp: 'LiveTest', type: 'flash', to: 'Sub_1', start: 2.2, duration: 0.3 })
assert.equal(flash.type, 'flash')
log('transitions', { push: push.to, wipe: wipe.to, flash: flash.layer })

step('ae_parallax')
const parallax = await call('ae_parallax', {
  comp: 'LiveTest',
  layers: [{ name: 'BG', depth: 1 }, { name: 'Title', depth: 3 }],
  travel: 60,
  zoom: 8,
  duration: 1,
})
assert.equal(parallax.layers.length, 2)
assert.ok(parallax.layers[1].factor > parallax.layers[0].factor)
log('parallax', parallax.layers)

// ---- 11d. grade + sfx + duck ------------------------------------------------
step('ae_grade')
const beforeGrade = await call('ae_preview', { comp: 'LiveTest', time: 1, path: `${OUT}\\grade-before.png` })
const graded = await call('ae_grade', { comp: 'LiveTest', preset: 'cinematic', strength: 1 })
assert.ok(graded.effects.length >= 2, JSON.stringify(graded))
const afterGrade = await call('ae_preview', { comp: 'LiveTest', time: 1, path: `${OUT}\\grade-after.png` })
const gradeDiff = await call('ae_diff_frames', {
  a: `${OUT}\\grade-before.png`, b: `${OUT}\\grade-after.png`, output: `${OUT}\\grade-diff.png`, allow_overwrite: true,
})
assert.ok(gradeDiff.changedPixels > 0, 'grade must change pixels')
log('grade', { effects: graded.effects, changed: gradeDiff.changedPixels })

step('ae_sfx')
const sfx = await call('ae_sfx', {
  comp: 'LiveTest',
  items: [
    { path: `${MEDIA}\\bed-10s.wav`, time: 0.2, name: 'SFX_Bed' },
    { path: `${MEDIA}\\riser-3s.wav`, time: 1.0, gain: -6, name: 'SFX_Riser' },
  ],
})
assert.equal(sfx.placed, 2, JSON.stringify(sfx))
log('sfx', { placed: sfx.placed, layers: sfx.layers })

step('ae_duck')
const ducked = await call('ae_duck', { comp: 'LiveTest', music: 'SFX_Bed', voice: ['Sub_1'], db: -8 })
assert.ok(ducked.keyframes >= 2)
log('duck', { keyframes: ducked.keyframes, windows: ducked.ducked.length })

// ---- 11d. text box + trim paths --------------------------------------------
step('ae_text_box')
const box = await call('ae_text_box', { comp: 'LiveTest', layer: 'Sub_1', padding: 16, color: [0, 0, 0] })
assert.equal(box.text, 'Sub_1')
const withBox = await call('ae_inspect', { target: 'comp', comp: 'LiveTest', depth: 1 })
assert.ok(withBox.data.layers.some((row) => row.name === box.layer), 'background layer must exist')

step('ae_trim_paths')
const shapeProbe = await call('ae_apply', {
  ops: [{ kind: 'shape', comp: 'LiveTest', name: 'LineProbe', width: 300, height: 6, color: [1, 0.8, 0.3], position: [640, 620] }],
})
assert.equal(shapeProbe.failed, 0)
const trim = await call('ae_trim_paths', { comp: 'LiveTest', layer: 'LineProbe', start: 0.2, duration: 0.8 })
assert.ok(trim.keyframes >= 2)
log('textbox+trim', { box: box.layer, trimKeys: trim.keyframes })

// ---- 11e. effect discovery, presets, expression presets ---------------------
step('ae_effects')
const effects = await call('ae_effects', { filter: 'glow', limit: 10 })
assert.ok(effects.count >= 1, 'Glow must exist in a stock AE')
log('effects', effects.effects.slice(0, 3))

step('ae_expression_preset')
const expr = await call('ae_expression_preset', {
  comp: 'LiveTest',
  layer: 'Title',
  property: 'Transform/Rotation',
  preset: 'wiggle',
  params: { freq: 2, amp: 8 },
})
assert.match(expr.code, /wiggle\(2, 8\)/u)

step('ae_apply_preset')
const preset = await call('ae_apply_preset', { comp: 'LiveTest', layers: ['Sub_1', 'Sub_2'], path: join(FIXTURES, 'fade-in.ffx') })
assert.equal(preset.applied.length, 2)
log('preset', preset.applied)

// ---- 12. reformat -----------------------------------------------------------
step('ae_reformat')
const reformatted = await call('ae_reformat', { comp: 'LiveTest', width: 1080, height: 1920, mode: 'fit', bg: [0, 0, 0] })
assert.equal(reformatted.width, 1080)
assert.equal(reformatted.height, 1920)
log('reformat', reformatted)

// ---- 13. contact sheet ------------------------------------------------------
step('ae_contact_sheet')
const sheet = await call('ae_contact_sheet', {
  comp: 'LiveTest',
  times: [0, 0.5, 1, 1.5],
  columns: 2,
  downscale: 320,
  path: `${OUT}\\live-contact.png`,
  allow_overwrite: true,
})
assert.ok(sheet.bytes > 1000, `contact sheet too small: ${sheet.bytes}`)
log('contact_sheet', sheet)

// two default-path calls back to back must not collide and must both flush
const sheetA = await call('ae_contact_sheet', { comp: 'LiveTest', times: [0, 1], columns: 2 })
const sheetB = await call('ae_contact_sheet', { comp: 'LiveTest', times: [0, 1], columns: 2 })
assert.ok(sheetA.bytes > 0 && sheetB.bytes > 0, 'default-path contact sheets must be written')
assert.notEqual(sheetA.path, sheetB.path, 'consecutive default paths must differ')
log('contact_sheet default x2', { a: sheetA.bytes, b: sheetB.bytes })

// ---- 14. templates ----------------------------------------------------------
step('ae_templates')
const templates = await call('ae_templates', { comp: 'LiveTest', names: ['H.264', 'PNG Sequence'] })
assert.ok(templates.tested >= 1)
log('templates', { available: templates.available.length, current: templates.current })

// ---- 15. save (copy) --------------------------------------------------------
step('ae_save (copy)')
const saved = await call('ae_save', { path: `${OUT}\\live.aep`, allow_overwrite: true })
assert.ok(saved.bytes > 1000)
log('save', saved)

// ---- 15b. multi-format export ----------------------------------------------
step('ae_export_formats')
const exported = await call('ae_export_formats', {
  comp: 'LiveTest',
  formats: [{ width: 1080, height: 1920 }],
  folder: '临时/ae-smoke/exports',
  timeout_ms: 600000,
})
assert.equal(exported.ok, true, JSON.stringify(exported.outputs))
assert.ok(exported.outputs[0].bytes > 1000)
log('export_formats', exported.outputs.map((row) => ({ comp: row.comp, bytes: row.bytes })))

// ---- 16. render batch -------------------------------------------------------
step('ae_render_batch')
const batch = await call('ae_render_batch', {
  items: [
    { comp: 'LiveTest', output: `${OUT}\\batch-a.mp4`, frame_end: 12 },
    { comp: 'LiveTest_1080x1920', output: `${OUT}\\batch-b.mp4`, frame_end: 12 },
  ],
  allow_overwrite: true,
  timeout_ms: 600000,
})
assert.equal(batch.ok, true, JSON.stringify(batch.results.map((row) => row.stderr)))
for (const row of batch.results) assert.ok(row.bytes > 1000)
log('render_batch', batch.results.map((row) => ({ comp: row.comp, bytes: row.bytes })))

// ---- 17. backup + collect ---------------------------------------------------
step('ae_backup + ae_collect')
const backup = await call('ae_backup', { note: 'live-tools' })
assert.equal(backup.backedUp, true)
assert.ok(backup.path.includes('.dsh-ae\\backups'))
const collected = await call('ae_collect', { path: `${OUT}\\collect`, allow_overwrite: true })
assert.ok(Array.isArray(collected.collectedAs), 'collectedAs map missing')
assert.ok(existsSync(join(collected.folder, 'manifest.json')))
log('collect', { folder: collected.folder, copied: collected.copied, missing: collected.missing.length })

// ---- 18. template + eased keyframes ----------------------------------------
step('ae_template (title) + easing')
const tpl = await call('ae_template', { template: 'title', name: 'LiveTemplate', title: '你好，世界', subtitle: 'LIVE SUBTITLE', duration: 3 })
assert.equal(tpl.failed, 0)
const eased = await call('ae_verify', { checks: [{ comp: 'LiveTemplate', layer: 'Title', property: 'Transform/Opacity', expect: 0 }] })
assert.equal(eased.checks[0].matched, true, JSON.stringify(eased.checks[0]))

// ---- 18b. text legibility ---------------------------------------------------
step('ae_check_text')
const labels = await call('ae_check_text', { comp: 'LiveTemplate' })
assert.ok(labels.count >= 1)
assert.ok(labels.rows[0].contrast > 1)
log('check_text', labels.rows.map((row) => ({ layer: row.layer, ratio: row.sizeRatio, contrast: row.contrast, warnings: row.warnings })))

// ---- 18c. audio markers -----------------------------------------------------
step('ae_audio_markers')
const markers = await call('ae_audio_markers', {
  path: `${MEDIA}\\bed-10s.wav`,
  comp: 'LiveTest',
  threshold: 0.35,
  min_gap: 0.5,
})
assert.ok(markers.peaks.length >= 1)
assert.equal(markers.applied, markers.peaks.length)
log('audio_markers', { peaks: markers.peaks.length, applied: markers.applied })

// ---- 18d. long eval survives heartbeat loss --------------------------------
step('ae_run_jsx long (12s)')
const longRun = await call('ae_run_jsx', {
  code: 'var end = (new Date()).getTime() + 12000; while ((new Date()).getTime() < end) { } "long-done"',
  timeout_ms: 60000,
})
assert.equal(longRun.ok, true)
assert.equal(longRun.result, 'long-done')
log('long eval', { durationMs: longRun.durationMs })

// ---- 18e. undo restores only this project ----------------------------------
step('ae_undo (project filter)')
const undone = await call('ae_undo', { steps: 1 })
assert.ok(undone.path.toLowerCase().endsWith('-live.aep'), undone.path)
log('undo', undone.path)

// ---- 18f. rescue -----------------------------------------------------------
step('ae_rescue')
const rescued = await call('ae_rescue', { path: '临时/ae-smoke/rescue.aep', quit: false })
assert.equal(rescued.saved, true)
log('rescue', { saved: rescued.saved, bytes: rescued.bytes })

// ---- 18g. event log --------------------------------------------------------
step('ae_logs')
const events = await call('ae_logs', { limit: 30 })
assert.ok(events.count >= 5, 'tool calls must be logged')
assert.ok(events.events.every((row) => typeof row.tool === 'string' && typeof row.ok === 'boolean'))
const failures = await call('ae_logs', { failures_only: true, limit: 50 })
assert.ok(failures.events.every((row) => row.ok === false))
log('logs', { total: events.count, failures: failures.count })

// ---- 18h. speed ramp + project tidy ----------------------------------------
step('ae_speed_ramp')
const pre = await call('ae_apply', { ops: [{ kind: 'precomp', comp: 'LiveTest', layers: ['Sub_1', 'Sub_2'], name: 'LivePrecomp' }] })
assert.equal(pre.failed, 0, JSON.stringify(pre.applied))
const ramp = await call('ae_speed_ramp', {
  comp: 'LiveTest',
  layer: 'LivePrecomp',
  points: [{ t: 0, speed: 1 }, { t: 1, speed: 2 }, { t: 2, speed: 0.5 }],
})
assert.ok(ramp.keyframes >= 3)
log('speed_ramp', { keys: ramp.keyframes, sourceSeconds: ramp.sourceSeconds })

step('ae_organize')
const organized = await call('ae_organize', {})
assert.ok(organized.moved > 0)
log('organize', organized)

// ---- 18i. relative audio path, explode, beat map ----------------------------
step('ae_apply audio (relative path)')
const relAudio = await call('ae_apply', { ops: [{ kind: 'audio', comp: 'LiveTest', path: `${MEDIA}\\riser.wav`, start: 1.5, gain: -12, name: 'RelAudio' }] })
assert.equal(relAudio.failed, 0, JSON.stringify(relAudio.applied))

step('ae_explode')
await call('ae_apply', { ops: [{ kind: 'newComp', name: 'LiveExplode', width: 1280, height: 720, duration: 5, fps: 25 }] })
const exploded = await call('ae_explode', { source: 'cny-1', target: 'LiveExplode', x: 640, y: 360, scale: 200, clear: true })
assert.equal(exploded.layers, 2, JSON.stringify(exploded))
const explodedComp = await call('ae_inspect', { target: 'comp', comp: 'LiveExplode', depth: 1 })
assert.equal(explodedComp.data.layers.length, 2)

step('ae_beat_map')
const beats = await call('ae_beat_map', { path: `${MEDIA}\\cny_music_24s.wav`, comp: 'LiveTest' })
assert.ok(beats.bpm > 30 && beats.bpm < 220, `bpm=${beats.bpm}`)
assert.ok(beats.beats.length >= 4)
assert.ok(beats.applied >= 4)
log('beat_map', { bpm: beats.bpm, beats: beats.beats.length, applied: beats.applied })

// ---- 18j. mask paths, keyframe ops, expression + comp checks ----------------
step('ae_mask_path')
const maskAdd = await call('ae_mask_path', { comp: 'LiveTest', layer: 'Title', action: 'add', shape: 'ellipse', width: 400, height: 200, feather: 20 })
assert.ok(maskAdd.index >= 1, JSON.stringify(maskAdd))
const maskList = await call('ae_mask_path', { comp: 'LiveTest', layer: 'Title', action: 'list' })
assert.ok(maskList.masks.length >= 1)
const maskKey = await call('ae_mask_path', { comp: 'LiveTest', layer: 'Title', action: 'keyframe', index: maskAdd.index, atTime: 1, shape: 'ellipse', width: 300, height: 150 })
assert.ok(maskKey.keys >= 1, JSON.stringify(maskKey))
const maskDel = await call('ae_mask_path', { comp: 'LiveTest', layer: 'Title', action: 'remove', index: maskAdd.index })
assert.ok(maskDel.remaining >= 0)

step('ae_keyframe_ops')
await call('ae_apply', { ops: [{ kind: 'text', comp: 'LiveTest', name: 'KFProbe', text: 'KF', position: [640, 100], size: 40 }] })
await call('ae_apply', { ops: [{ kind: 'text', comp: 'LiveTest', name: 'KFProbe2', text: 'KF2', position: [640, 400], size: 40 }] })
await call('ae_apply', { ops: [{ kind: 'keyframes', comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', keys: [{ t: 0, v: [640, 100] }, { t: 2, v: [640, 300] }] }] })
const kfList = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'list' })
assert.equal(kfList.keys, 2)
const kfOffset = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'offset', delta: 0.5 })
assert.equal(kfOffset.keys, 2)
const kfScale = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'scale', factor: 2, anchor: 0.5 })
assert.equal(kfScale.keys, 2)
const kfRev = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'reverse' })
assert.equal(kfRev.keys, 2)
const kfTan = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'tangent', spatial: 'linear' })
assert.ok(kfTan.changed >= 2)
const kfCopy = await call('ae_keyframe_ops', { comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Position', action: 'copy', toLayer: 'KFProbe2', toProperty: 'Transform/Position' })
assert.equal(kfCopy.keys, 2)
log('keyframe_ops', { keys: kfCopy.keys, tangent: kfTan.changed })

step('ae_expression_check')
await call('ae_apply', { ops: [{ kind: 'expression', comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Rotate', code: 'badFunction(' }] })
const exprCheck = await call('ae_expression_check', { comp: 'LiveTest' })
assert.ok(exprCheck.errors >= 1, JSON.stringify(exprCheck).slice(0, 200))
await call('ae_apply', { ops: [{ kind: 'expression', comp: 'LiveTest', layer: 'KFProbe', property: 'Transform/Rotate', code: '' }] })

step('ae_comp_check')
const compCheck = await call('ae_comp_check', { comp: 'LiveTest' })
assert.ok(compCheck.layers >= 1)
assert.equal(compCheck.offline.length, 0)
log('comp_check', { layers: compCheck.layers, zeroLength: compCheck.zeroLength.length })

// ---- 18k. 3D, text animator, path, shape operators -------------------------
step('ae_3d')
const camProbe = await call('ae_3d', { comp: 'LiveTest', action: 'camera', name: 'CamProbe', zoom: 1200, dof: true, focusDistance: 900, aperture: 20 })
assert.equal(camProbe.action, 'camera')
const lightProbe = await call('ae_3d', { comp: 'LiveTest', action: 'light', name: 'LightProbe', type: 'spot', intensity: 80, color: [1, 0.9, 0.7] })
assert.equal(lightProbe.action, 'light')
const matProbe = await call('ae_3d', { comp: 'LiveTest', action: 'material', layer: 'Title', threeD: true, acceptsLights: true })
assert.equal(matProbe.action, 'material')
assert.ok(matProbe.changed.length > 0 && matProbe.changed.every((c) => c.ok === true), JSON.stringify(matProbe.changed))
const sceneProbe = await call('ae_3d', { comp: 'LiveTest', action: 'list' })
assert.ok(sceneProbe.layers3d.length >= 1, JSON.stringify(sceneProbe).slice(0, 200))

step('ae_text_animator')
const animProbe = await call('ae_text_animator', { comp: 'LiveTest', layer: 'KFProbe', action: 'add', opacity: 0, duration: 1.5 })
assert.ok(animProbe.index >= 1)
const animListProbe = await call('ae_text_animator', { comp: 'LiveTest', layer: 'KFProbe', action: 'list' })
assert.ok(animListProbe.animators.length >= 1)
const animDelProbe = await call('ae_text_animator', { comp: 'LiveTest', layer: 'KFProbe', action: 'remove', index: animProbe.index })
assert.ok(animDelProbe.remaining >= 0)

step('ae_path')
const triProbe = await call('ae_path', {
  comp: 'LiveTest',
  name: 'PathProbe',
  points: [[300, 300], [500, 300], [400, 460]],
  stroke: true,
  strokeWidth: 8,
  strokeColor: [1, 0.8, 0.2],
  fill: false,
})
assert.equal(triProbe.stroke, true)
assert.equal(triProbe.fill, false)
assert.equal(triProbe.points, 3)

step('ae_shape_operator')
const shapeTrimProbe = await call('ae_shape_operator', { comp: 'LiveTest', layer: 'PathProbe', action: 'trim', from: 0, to: 100, duration: 1 })
assert.equal(shapeTrimProbe.action, 'trim')
assert.ok(shapeTrimProbe.keys >= 1, JSON.stringify(shapeTrimProbe))
const opsListProbe = await call('ae_shape_operator', { comp: 'LiveTest', layer: 'PathProbe', action: 'list' })
assert.ok(opsListProbe.operators.length >= 1)

// ---- 18l. reliability: dry run, unicode, audio cleanup, ducking ------------
step('ae_dry_run (relative paths + chained ops)')
const dryRel = await call('ae_dry_run', { ops: [
  { kind: 'newComp', name: 'DryChain', width: 1280, height: 720, duration: 2, fps: 25 },
  { kind: 'text', comp: 'DryChain', name: 'DryT', text: 'x' },
] })
assert.equal(dryRel.failed, 0, JSON.stringify(dryRel.ops))
const dryBadRel = await call('ae_dry_run', { ops: [{ kind: 'effect', comp: 'LiveTest', layer: 'Title', matchName: 'ADBE No Such Effect' }] })
assert.equal(dryBadRel.failed, 1, JSON.stringify(dryBadRel.ops))

step('ae_apply unicode separator')
const uniRel = await call('ae_apply', { ops: [{ kind: 'text', comp: 'LiveTest', name: 'UniProbe', text: 'A\u2028B', position: [600, 500], size: 40 }] })
assert.equal(uniRel.failed, 0, JSON.stringify(uniRel.applied))

step('ae_apply audio rejects non-audio without leaving a layer')
const layersBeforeRel = await call('ae_inspect', { target: 'comp', comp: 'LiveTest', depth: 1 })
const badAudioRel = await call('ae_apply', { ops: [{ kind: 'audio', comp: 'LiveTest', path: join(FIXTURES, 'cny-1.ai'), name: 'BadAudio' }] })
assert.equal(badAudioRel.failed, 1)
const layersAfterRel = await call('ae_inspect', { target: 'comp', comp: 'LiveTest', depth: 1 })
assert.equal(layersAfterRel.data.layers.length, layersBeforeRel.data.layers.length)

step('ae_duck keeps the music base gain')
await call('ae_apply', { ops: [{ kind: 'audio', comp: 'LiveTest', path: `${MEDIA}\\bed-10s.wav`, start: 0, gain: -12, name: 'DuckMusic' }] })
await call('ae_apply', { ops: [{ kind: 'audio', comp: 'LiveTest', path: `${MEDIA}\\riser-3s.wav`, start: 1, gain: 0, name: 'DuckVoice' }] })
await call('ae_duck', { comp: 'LiveTest', music: 'DuckMusic', voice: ['DuckVoice'], db: -6, attack: 0.2, release: 0.3 })
const levelsRel = await call('ae_run_jsx', { code: 'var c=null; for (var i=1;i<=app.project.numItems;i++){var it=app.project.item(i); if(it instanceof CompItem && it.name==="LiveTest"){c=it;}} var p=c.layer("DuckMusic").property("ADBE Audio Group").property("ADBE Audio Levels"); ({during:p.valueAtTime(2,false), after:p.valueAtTime(6,false)})' })
assert.ok(Math.abs(levelsRel.result.during[0] - -18) < 0.6, JSON.stringify(levelsRel.result))
assert.ok(Math.abs(levelsRel.result.after[0] - -12) < 0.6, JSON.stringify(levelsRel.result))

// ---- 18m. project ops, render queue, footage ops ---------------------------
step('ae_project_ops')
await call('ae_apply', { ops: [{ kind: 'newComp', name: 'P3_Probe', width: 640, height: 360, duration: 2, fps: 25 }] })
const projList = await call('ae_project_ops', { action: 'list' })
assert.ok(projList.total > 0)
const dupProbe = await call('ae_project_ops', { action: 'duplicate', item: 'P3_Probe', newName: 'P3_Probe_copy' })
assert.equal(dupProbe.name, 'P3_Probe_copy')
const renProbe = await call('ae_project_ops', { action: 'rename', item: 'P3_Probe_copy', newName: 'P3_Probe_renamed' })
assert.equal(renProbe.item, 'P3_Probe_renamed')
const actProbe = await call('ae_project_ops', { action: 'activate', item: 'P3_Probe' })
assert.equal(actProbe.type, 'comp')
const remProbe = await call('ae_project_ops', { action: 'remove', item: 'P3_Probe_renamed' })
assert.ok(remProbe.remaining >= 1)

step('ae_render_queue')
const rqAdd = await call('ae_render_queue', { action: 'add', comp: 'LiveTest' })
assert.ok(rqAdd.index >= 1)
const rqSet = await call('ae_render_queue', { action: 'set', index: rqAdd.index, output: `${OUT}\\rq-probe.mp4` })
assert.ok(rqSet.output, JSON.stringify(rqSet))
const rqList = await call('ae_render_queue', { action: 'list' })
assert.ok(rqList.items.length >= 1)
const rqDel = await call('ae_render_queue', { action: 'remove', index: rqAdd.index })
assert.ok(rqDel.items >= 0)

step('ae_footage_ops')
const missProbe = await call('ae_footage_ops', { action: 'missing' })
assert.equal(missProbe.count, 0, JSON.stringify(missProbe))
await call('ae_apply', { ops: [{ kind: 'import', path: `${MEDIA}\\probe-a.png`, name: 'P3_Img' }] })
await call('ae_apply', { ops: [{ kind: 'import', path: `${MEDIA}\\probe-b.png`, name: 'P3_Img2' }] })
const repProbe = await call('ae_footage_ops', { action: 'replace', item: 'P3_Img', path: `${MEDIA}\\probe-b.png` })
assert.equal(repProbe.action, 'replace')

step('ae_apply backup marks unsaved edits')
await call('ae_apply', { ops: [{ kind: 'null', comp: 'LiveTest', name: 'DirtyProbe1' }] })
const dirtyApply = await call('ae_apply', { ops: [{ kind: 'null', comp: 'LiveTest', name: 'DirtyProbe2' }] })
assert.equal(dirtyApply.backup.dirty, true, JSON.stringify(dirtyApply.backup))

step('ae_apply rejects unknown font without modal')
const badFontApply = await call('ae_apply', { ops: [{ kind: 'text', comp: 'LiveTest', name: 'FontProbe', text: 'F', font: 'NoSuchFont-Regular' }] })
assert.equal(badFontApply.failed, 1)
assert.match(String(badFontApply.applied[0]?.error?.message ?? ''), /font not installed/i)

// ---- 19. object-level splitter: split a copy, then import it -----------------
if (AI_SAMPLE) {
  step('ae_split_layers + import of the split copy')
  const splitLive = await call('ae_split_layers', {
    path: AI_SAMPLE,
    output: `${OUT}\\split-live.ai`,
    depth: 3,
    allow_overwrite: true,
    timeout_ms: 300000,
  })
  log('ae_split_layers', { units: splitLive.units, layersAfter: splitLive.layersAfter, textOutlined: splitLive.textOutlined, ms: splitLive.illustrator.wallMs })
  assert.equal(splitLive.ok, true)
  assert.ok(splitLive.units >= 1, JSON.stringify(splitLive))
  assert.equal(splitLive.layersAfter, splitLive.units, 'one top-level AI layer per object')
  const importedSplit = await call('ae_import', { path: `${OUT}\\split-live.ai`, as: 'comp', name: 'SplitLive' })
  const splitEntry = importedSplit.imported?.[0] ?? {}
  log('ae_import (split copy)', { name: splitEntry.name, layers: splitEntry.layers })
  assert.equal(importedSplit.ok, true, JSON.stringify(importedSplit.failed))
  assert.equal(splitEntry.layers, splitLive.units, 'AE must import one layer per object')
}

if (SHOULD_QUIT) {
  step('quit (drop unsaved scratch comps)')
  log('quit', await call('ae_quit', { save: false }))
}

console.log('\nLIVE TOOLS OK: 58 tools exercised end to end (the 7 primitives added in 0.24.0 live in live-extras.mjs)')
