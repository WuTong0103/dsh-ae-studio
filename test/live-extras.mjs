// Live suite for the 0.24.0 primitives: time, markers, layer switches,
// effect editing, comp switches, Essential Graphics controllers, batch.
// Self-contained: builds its own scratch comp "LiveExtras" and removes it.
//
//   node --import ./test/stubs/register.mjs test/live-extras.mjs [workspace] [--keep]
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const args = process.argv.slice(2)
const WORKSPACE = args.find((value) => !value.startsWith('--')) ?? DEFAULT_WORKSPACE
const KEEP = args.includes('--keep')
const COMP = 'LiveExtras'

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

const plugin = await import(`../index.js?extras=${Date.now()}`)
const tools = new Map()
plugin.apply({ tools: { register(tool) { tools.set(tool.name, tool) } }, skills: { register() {} } }, CONFIG)
// Run under the invoking DSH session when there is one, so the harness does not
// strand the shared AE bridge on a throwaway session id.
const SESSION = process.env.DSH_SESSION_ID || 'session-test-extras'
const exec = { agent: { id: SESSION, session: { header: { cwd: WORKSPACE } } } }
const call = (name, params = {}) => tools.get(name).execute(params, exec)
const step = (label) => console.log(`\n--- ${label} ---`)

// The bridge may belong to the interactive session that launched AE; take it.
// force=true re-injects bootstrap.jsx, so a run always exercises THIS checkout's
// AE-side script instead of one written before the last edit.
await call('ae_launch', { takeover: true, force: true, timeout_ms: 120000 })

// A previous run (or a crash) may have left the scratch comp behind.
await call('ae_run_jsx', {
  code: `var removed = 0; for (var i = app.project.numItems; i >= 1; i--) { var it = app.project.item(i); if (it instanceof CompItem && (it.name.indexOf("${COMP}") === 0 || it.name === "LogoReveal")) { it.remove(); removed++; } } removed`,
})

step('scratch comp')
const built = await call('ae_apply', {
  ops: [
    { kind: 'newComp', name: COMP, width: 640, height: 360, duration: 4, fps: 25 },
    { kind: 'solid', comp: COMP, name: 'BG', color: [0.05, 0.06, 0.1] },
    { kind: 'text', comp: COMP, name: 'Title', text: 'EXTRAS', size: 48, position: [320, 180] },
  ],
})
assert.equal(built.failed, 0, JSON.stringify(built.applied))

step('ae_time')
const time0 = await call('ae_time', { comp: COMP })
assert.equal(time0.fps, 25)
assert.equal(time0.duration, 4)
assert.equal(time0.frame, 0)
// AE snaps comp.time to the frame grid, so compare within one frame.
const FRAME = 1 / 25 + 1e-6
const moved = await call('ae_time', { comp: COMP, action: 'set', time: 1.5 })
assert.ok(Math.abs(moved.time - 1.5) <= FRAME, JSON.stringify(moved))
const workArea = await call('ae_time', { comp: COMP, action: 'workarea', start: 0.5, duration: 2 })
assert.ok(Math.abs(workArea.start - 0.5) <= FRAME, JSON.stringify(workArea))
assert.ok(Math.abs(workArea.duration - 2) <= FRAME, JSON.stringify(workArea))
await assert.rejects(() => call('ae_time', { comp: COMP, action: 'workarea', start: 3, duration: 5 }), /exceeds/u)
await assert.rejects(() => call('ae_time', { comp: COMP, action: 'set', time: 99 }), /out of range/u)
console.log(JSON.stringify({ moved, workArea }, null, 2))

step('ae_markers')
await call('ae_markers', { comp: COMP, action: 'add', time: 1, comment: 'one' })
await call('ae_markers', { comp: COMP, action: 'add', time: 2.5, comment: 'two' })
const listed = await call('ae_markers', { comp: COMP, action: 'list' })
assert.equal(listed.count, 2, JSON.stringify(listed.markers))
assert.deepEqual(listed.markers.map((marker) => marker.comment), ['one', 'two'])
const nearest = await call('ae_markers', { comp: COMP, action: 'nearest', time: 2.4 })
assert.equal(nearest.marker.comment, 'two')
const snapped = await call('ae_markers', { comp: COMP, action: 'snap', time: 0.2 })
assert.ok(Math.abs(snapped.time - 1) < 0.001, JSON.stringify(snapped))
const removedMarker = await call('ae_markers', { comp: COMP, action: 'remove', index: 1 })
assert.equal(removedMarker.count, 1)
const layerMarker = await call('ae_markers', { comp: COMP, action: 'add', time: 0.5, layer: 'Title', comment: 'on the title' })
assert.equal(layerMarker.owner, 'layer:Title')
console.log(JSON.stringify({ listed, nearest, snapped, layerMarker }, null, 2))

step('ae_layer_ops')
const info = await call('ae_layer_ops', { comp: COMP, layer: 'Title' })
assert.equal(info.action, 'info')
assert.equal(info.type, 'text', JSON.stringify(info))
assert.match(String(info.matchName), /Text/u)
const guided = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'switch', switches: { guide: true } })
assert.equal(guided.switches.guide, true, JSON.stringify(guided))
const unguided = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'switch', switches: { guide: false } })
assert.equal(unguided.switches.guide, false)
const badSwitch = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'switch', switches: { nope: true } })
assert.ok(badSwitch.failed.nope, JSON.stringify(badSwitch))
const separated = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'separate-dimensions' })
assert.equal(separated.dimensionsSeparated, true)
const combined = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'combine-dimensions' })
assert.equal(combined.dimensionsSeparated, false)
const copy = await call('ae_layer_ops', { comp: COMP, layer: 'Title', action: 'duplicate', name: 'TitleCopy' })
assert.equal(copy.name, 'TitleCopy')
const reordered = await call('ae_layer_ops', { comp: COMP, layer: 'TitleCopy', action: 'reorder', index: 1 })
assert.equal(reordered.index, 1)
console.log(JSON.stringify({ guided, separated, copy, badSwitch }, null, 2))

step('ae_effect_ops')
await call('ae_apply', {
  ops: [{ kind: 'effect', comp: COMP, layer: 'Title', matchName: 'ADBE Slider Control' }],
})
const effectsList = await call('ae_effect_ops', { comp: COMP, layer: 'Title' })
assert.equal(effectsList.count, 1, JSON.stringify(effectsList.effects))
const slider = effectsList.effects[0].params.find((param) => param.type === 'value')
assert.ok(slider, 'slider effect must expose a value parameter')
const setParam = await call('ae_effect_ops', {
  comp: COMP, layer: 'Title', action: 'set',
  effect: effectsList.effects[0].matchName, param: slider.matchName, value: 42,
})
assert.equal(setParam.value, 42, JSON.stringify(setParam))
const copied = await call('ae_effect_ops', {
  comp: COMP, layer: 'Title', action: 'copy',
  effect: effectsList.effects[0].matchName, targetLayer: 'BG', name: 'SliderCopy',
})
assert.equal(copied.effect, 'SliderCopy', JSON.stringify(copied))
assert.ok(copied.copied.length >= 1)
const reorderedFx = await call('ae_effect_ops', { comp: COMP, layer: 'BG', action: 'rename', effect: 'SliderCopy', name: 'SliderRenamed' })
assert.equal(reorderedFx.effect, 'SliderRenamed')
const removedFx = await call('ae_effect_ops', { comp: COMP, layer: 'BG', action: 'remove', effect: 'SliderRenamed' })
assert.equal(removedFx.remaining, 0)
console.log(JSON.stringify({ setParam, copied, removedFx }, null, 2))

step('ae_comp_ops')
const compOps = await call('ae_comp_ops', { comp: COMP, motionBlur: true, shutterAngle: 270, bgColor: [0.1, 0.2, 0.3] })
assert.equal(compOps.state.motionBlur, true, JSON.stringify(compOps))
assert.equal(compOps.state.shutterAngle, 270)
assert.ok(Array.isArray(compOps.state.bgColor))
await assert.rejects(() => call('ae_comp_ops', { comp: COMP }), /at least one/u)
console.log(JSON.stringify(compOps, null, 2))

step('ae_project_ops settings')
const settings = await call('ae_project_ops', { action: 'settings' })
assert.ok(settings.bitsPerChannel >= 8, JSON.stringify(settings))
console.log(JSON.stringify(settings, null, 2))

step('ae_mogrt (controllers)')
const none = await call('ae_mogrt', { comp: COMP })
assert.equal(none.count, 0, JSON.stringify(none))
const added = await call('ae_mogrt', {
  comp: COMP, action: 'add', layer: 'Title', property: 'Transform/Opacity', name: 'Opacity',
})
assert.equal(added.added, true, JSON.stringify(added))
assert.ok(added.count >= 1)
const controllers = await call('ae_mogrt', { comp: COMP })
assert.ok(controllers.names.includes('Opacity'), JSON.stringify(controllers))
await assert.rejects(
  () => call('ae_mogrt', { comp: COMP, action: 'add', layer: 'BG', property: 'Effects/No Such Effect/Value' }),
  /property not found|cannot be added|not found/u,
)
console.log(JSON.stringify({ none, added, controllers }, null, 2))

step('ae_batch')
const batch = await call('ae_batch', {
  steps: [
    { tool: 'ae_status' },
    { tool: 'ae_verify', args: { checks: [{ comp: COMP, layer: 'Title', property: 'Transform/Opacity' }] } },
    { tool: 'ae_markers', args: { comp: COMP, action: 'list' } },
  ],
})
assert.equal(batch.failed, 0, JSON.stringify(batch.steps.map((row) => ({ tool: row.tool, ok: row.ok, error: row.error }))))
const batchStop = await call('ae_batch', {
  steps: [{ tool: 'ae_time', args: { comp: 'NoSuchComp' } }, { tool: 'ae_status' }],
})
assert.equal(batchStop.count, 1, 'stop_on_error must halt the batch')
console.log(JSON.stringify(batch.steps.map((row) => ({ tool: row.tool, ok: row.ok, ms: row.ms })), null, 2))

step('ae_path get/set on an existing shape layer')
const createdPath = await call('ae_path', {
  comp: COMP, action: 'create', name: 'PathProbe',
  points: [[0, 0], [100, 0], [100, 100]], closed: true,
})
assert.equal(createdPath.points, 3)
const readPath = await call('ae_path', { comp: COMP, action: 'get', layer: 'PathProbe' })
assert.equal(readPath.action, 'get')
assert.equal(readPath.points, 3)
assert.equal(readPath.path.vertices.length, 3)
const rewrotePath = await call('ae_path', {
  comp: COMP, action: 'set', layer: 'PathProbe',
  points: [[0, 0], [200, 0], [200, 200], [0, 200]],
})
assert.equal(rewrotePath.points, 4)
const readAgain = await call('ae_path', { comp: COMP, action: 'get', layer: 'PathProbe' })
assert.equal(readAgain.points, 4)
console.log(JSON.stringify({ readPath: { points: readPath.points, closed: readPath.closed }, rewrotePath: rewrotePath.points }, null, 2))

step('ae_mask_path get')
await call('ae_mask_path', { comp: COMP, layer: 'BG', action: 'add', shape: 'ellipse', width: 200, height: 120 })
const maskRead = await call('ae_mask_path', { comp: COMP, layer: 'BG', action: 'get', index: 1 })
assert.equal(maskRead.action, 'get')
assert.equal(maskRead.points, 4, JSON.stringify(maskRead))
assert.equal(maskRead.closed, true)
console.log(JSON.stringify({ layer: maskRead.layer, points: maskRead.points, keys: maskRead.keys }, null, 2))

step('ae_text_animator selector extras')
await call('ae_text_animator', {
  comp: COMP, layer: 'Title', action: 'add', name: 'Sel1', opacity: 0, offset: 10, amount: 50,
})
const selectorEdit = await call('ae_text_animator', {
  comp: COMP, layer: 'Title', action: 'set-selector', animator: 'Sel1', offset: -25, endPct: 80,
})
assert.ok(selectorEdit.changed.includes('offset'), JSON.stringify(selectorEdit))
console.log(JSON.stringify(selectorEdit, null, 2))

step('ae_project_ops fonts / replace-font / autofix')
const fontList = await call('ae_project_ops', { action: 'fonts' })
assert.ok(fontList.count >= 1, JSON.stringify(fontList))
const fontName = fontList.fonts[0].font
const fontReplace = await call('ae_project_ops', { action: 'replace-font', find: fontName, replace: fontName })
assert.ok(fontReplace.replaced >= 1, JSON.stringify(fontReplace))
const autofix = await call('ae_project_ops', { action: 'autofix', find: 'DSHNoSuchProperty', replace: 'DSHNoSuchProperty2' })
assert.equal(autofix.applied, true, JSON.stringify(autofix))
console.log(JSON.stringify({ fonts: fontList, replaced: fontReplace.replaced, autofix }, null, 2))

step('ae_text_style (restyle in place)')
const styled = await call('ae_text_style', {
  comp: COMP, layer: 'Title', size: 64, color: [1, 0.85, 0.2], tracking: 20, fauxBold: true,
})
assert.ok(styled.applied.includes('size'), JSON.stringify(styled))
assert.equal(styled.state.size, 64)
console.log(JSON.stringify(styled, null, 2))

step('keyframe clear / remove')
await call('ae_apply', {
  ops: [{ kind: 'keyframes', comp: COMP, layer: 'Title', property: 'Transform/Opacity', keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] }],
})
const clearedKeys = await call('ae_keyframe_ops', { comp: COMP, layer: 'Title', property: 'Transform/Opacity', action: 'clear' })
assert.equal(clearedKeys.keys, 0, JSON.stringify(clearedKeys))
await call('ae_apply', {
  ops: [{ kind: 'keyframes', comp: COMP, layer: 'Title', property: 'Transform/Opacity', keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] }],
})
const removedKey = await call('ae_keyframe_ops', { comp: COMP, layer: 'Title', property: 'Transform/Opacity', action: 'remove', index: 1 })
assert.equal(removedKey.keys, 1, JSON.stringify(removedKey))

step('expression clear')
await call('ae_apply', { ops: [{ kind: 'expression', comp: COMP, layer: 'Title', property: 'Transform/Opacity', code: 'value' }] })
const exprCleared = await call('ae_apply', { ops: [{ kind: 'expression', comp: COMP, layer: 'Title', property: 'Transform/Opacity', clear: true }] })
assert.equal(exprCleared.failed, 0, JSON.stringify(exprCleared.applied))
assert.equal(exprCleared.applied[0].result.cleared, true, JSON.stringify(exprCleared.applied[0]))

step('ae_shape_operator set / remove')
const trimAdd = await call('ae_shape_operator', { comp: COMP, layer: 'PathProbe', action: 'trim', from: 0, to: 100 })
const opList = await call('ae_shape_operator', { comp: COMP, layer: 'PathProbe', action: 'list' })
assert.ok(opList.operators.length >= 1, JSON.stringify(opList))
const trimIndex = opList.operators.find((row) => /Trim/u.test(row.matchName)).index
const trimSet = await call('ae_shape_operator', { comp: COMP, layer: 'PathProbe', action: 'set', index: trimIndex, to: 40 })
assert.ok(trimSet.applied.includes('to'), JSON.stringify(trimSet))
const trimRemove = await call('ae_shape_operator', { comp: COMP, layer: 'PathProbe', action: 'remove', index: trimIndex })
assert.equal(trimRemove.remaining, opList.operators.length - 1, JSON.stringify(trimRemove))
console.log(JSON.stringify({ trimAdd, trimSet, trimRemove }, null, 2))

step('ae_template logo_reveal')
const logo = await call('ae_template', { template: 'logo_reveal', name: 'LogoReveal', title: 'LOGO', subtitle: 'tagline', duration: 3 })
assert.equal(logo.comp, 'LogoReveal', JSON.stringify(logo))
assert.equal(logo.failed, 0, JSON.stringify(logo))
const logoInfo = await call('ae_inspect', { target: 'comp', comp: 'LogoReveal', depth: 1 })
assert.ok(logoInfo.data.layers.length >= 4, JSON.stringify(logoInfo.data.layers.map((layer) => layer.name)))
console.log(JSON.stringify({ template: logo.name, layers: logoInfo.data.layers.map((layer) => layer.name) }, null, 2))

step('ae_checkpoint save / list / restore')
const checkpoint = await call('ae_checkpoint', { action: 'save', name: 'live-extras' })
assert.equal(checkpoint.saved, true, JSON.stringify(checkpoint))
const checkpointList = await call('ae_checkpoint', { action: 'list' })
assert.ok(checkpointList.count >= 1, JSON.stringify(checkpointList))
const restored = await call('ae_checkpoint', { action: 'restore', name: checkpoint.path.split(/[\\/]/u).pop() })
assert.ok(restored.comps >= 1, JSON.stringify(restored))
console.log(JSON.stringify({ saved: checkpoint.path, mode: checkpoint.mode, listed: checkpointList.count, restored }, null, 2))

step('cleanup')
if (!KEEP) {
  const removed = await call('ae_run_jsx', {
    code: `var n = 0; for (var i = app.project.numItems; i >= 1; i--) { var it = app.project.item(i); if (it instanceof CompItem && (it.name.indexOf("${COMP}") === 0 || it.name === "LogoReveal")) { it.remove(); n++; } } n`,
  })
  console.log(JSON.stringify(removed))
}

console.log('\nLIVE EXTRAS OK: time, markers, layer switches, effects, comp switches, mogrt controllers, batch')
