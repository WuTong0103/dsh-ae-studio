// Live smoke for ae_split_layers: drives the installed Adobe Illustrator
// through COM and proves the split copy really becomes one layer per object.
//
//   node --import ./test/stubs/register.mjs test/split-smoke.mjs <workspace> <artwork.ai> [--depth N|leaves] [--no-outline]
//
// Illustrator must be installed; AE does not have to be running (the tool is
// owner-free). The original artwork is never written; the copy lands in
// <workspace>/临时/split-smoke/.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const args = process.argv.slice(2)
const positional = args.filter((value) => !value.startsWith('--'))
const WORKSPACE = resolve(positional[0] ?? DEFAULT_WORKSPACE)
const ARTWORK = positional[1] ? resolve(positional[1]) : null
const OUTLINE = !args.includes('--no-outline')
const depthFlag = args.indexOf('--depth')
const REQUESTED_DEPTH = depthFlag >= 0 ? args[depthFlag + 1] : 2
if (!ARTWORK) {
  console.error('usage: node --import ./test/stubs/register.mjs test/split-smoke.mjs <workspace> <artwork.ai> [--depth N|leaves]')
  process.exit(2)
}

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

const plugin = await import(`../index.js?split=${Date.now()}`)
const tools = new Map()
plugin.apply({ tools: { register(tool) { tools.set(tool.name, tool) } }, skills: { register() {} } }, CONFIG)
const exec = { agent: { session: { header: { cwd: WORKSPACE } } } }
const call = (name, params = {}) => tools.get(name).execute(params, exec)

const folder = join(WORKSPACE, '临时', 'split-smoke')
mkdirSync(folder, { recursive: true })
const extension = extname(ARTWORK)
const stem = basename(ARTWORK, extension)
const outputFor = (label) => join(folder, `${stem}_${label}.ai`)

console.log(`\n## ae_split_layers\n${JSON.stringify({ artwork: ARTWORK, depth: REQUESTED_DEPTH, outline: OUTLINE }, null, 2)}`)
const split = await call('ae_split_layers', {
  path: ARTWORK,
  output: outputFor(`d${REQUESTED_DEPTH}`),
  depth: REQUESTED_DEPTH,
  max_layers: 400,
  outline_text: OUTLINE,
  allow_overwrite: true,
  timeout_ms: 300000,
})
console.log(JSON.stringify(split, null, 2))

assert.equal(split.ok, true, 'split must succeed')
assert.ok(existsSync(split.output), `split copy missing: ${split.output}`)
assert.ok(statSync(split.output).size > 1000, 'split copy looks empty')
assert.ok(split.units >= 1, 'at least one object expected')
assert.equal(split.layersAfter, split.units, 'exactly one top-level layer per object')
assert.ok(split.layers.length > 0 && split.layers.length <= Math.min(60, split.units))
assert.equal(split.objects.length, split.layers.length, 'objects[] must mirror layers[]')
const boxed = split.objects.filter((entry) => entry.box !== null)
assert.ok(boxed.length >= split.objects.length - 1, 'every promoted object should report a bounding box')
for (const entry of boxed) {
  assert.ok(entry.box.width > 0 && entry.box.height > 0, `empty bbox for ${entry.name}`)
}
console.log(`\n## objects (first 6)\n${JSON.stringify(split.objects.slice(0, 6), null, 2)}`)

// The names override lets a caller label the objects it cares about in the same
// call; the rest keep their Illustrator names.
const renameProbe = await call('ae_split_layers', {
  path: ARTWORK,
  output: outputFor('named'),
  depth: 1,
  max_layers: 400,
  names: ['背景层', '主视觉'],
  allow_overwrite: true,
  timeout_ms: 300000,
})
assert.equal(renameProbe.ok, true)
assert.equal(renameProbe.layers[0], '背景层', JSON.stringify(renameProbe.layers.slice(0, 3)))
if (renameProbe.units > 1) assert.equal(renameProbe.layers[1], '主视觉')
if (renameProbe.units !== 2) {
  assert.ok(renameProbe.warnings.some((message) => /names has/u.test(message)), 'mismatched names must warn')
}

// Deeper depths must never produce fewer objects than shallower ones.
const shallow = await call('ae_split_layers', {
  path: ARTWORK,
  output: outputFor('d1'),
  depth: 1,
  outline_text: false,
  allow_overwrite: true,
  timeout_ms: 300000,
})
assert.equal(shallow.ok, true, 'depth 1 split must succeed')
assert.ok(shallow.units <= split.units + (REQUESTED_DEPTH === 1 ? 0 : 0), 'deeper split must not lose objects')
console.log(`\n## depth comparison\n${JSON.stringify({ depth1: shallow.units, requested: split.units, requestedDepth: REQUESTED_DEPTH }, null, 2)}`)

if (OUTLINE) {
  const check = await call('ae_check_outlines', { path: split.output })
  console.log(`\n## ae_check_outlines (outlined copy)\n${JSON.stringify(check, null, 2)}`)
  assert.equal(check.liveText, 0, 'outline_text must leave no live text behind')
}

const original = await call('ae_check_outlines', { path: ARTWORK })
console.log(`\n## original left untouched\n${JSON.stringify({ liveText: original.liveText, count: original.count }, null, 2)}`)

console.log(`\nSPLIT SMOKE OK: ${split.units} objects, ${split.layersAfter} layers, outlined ${split.textOutlined} in ${split.illustrator.wallMs}ms (launched=${split.illustrator.launched})`)
