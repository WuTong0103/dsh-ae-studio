// Live checks for the 0.28.0 fixes: templates probe without a comp, scene kit,
// organise bins, audio -> wav -> beat map, relink-folder, empty search result.
//
//   node --import ./test/stubs/register.mjs test/live-fixes.mjs [workspace] [--keep]
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, copyFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const args = process.argv.slice(2)
const WORKSPACE = args.find((value) => !value.startsWith('--')) ?? DEFAULT_WORKSPACE
const KEEP = args.includes('--keep')

const CONFIG = {
  aeExecutable: '', stateDir: '', pollMs: 100, timeoutMs: 120000, launchTimeoutMs: 240000,
  renderTimeoutMs: 600000, maxOutputChars: 20000, restrictToWorkspace: true,
  registerSkill: true, backupOnApply: true, backupKeep: 30,
}
const plugin = await import(`../index.js?fixes=${Date.now()}`)
const tools = new Map()
plugin.apply({ tools: { register(tool) { tools.set(tool.name, tool) } }, skills: { register() {} } }, CONFIG)
const SESSION = process.env.DSH_SESSION_ID || 'session-test-fixes'
const exec = { agent: { id: SESSION, session: { header: { cwd: WORKSPACE } } } }
const call = (name, params = {}) => tools.get(name).execute(params, exec)
const step = (label) => console.log(`\n--- ${label} ---`)

await call('ae_launch', { takeover: true, force: true, timeout_ms: 120000 })
const ws = (await call('ae_status')).workspaceRoot

step('templates on an empty project (auto throwaway comp)')
const tpl = await call('ae_templates', {})
assert.ok(tpl.tested > 0, JSON.stringify(tpl))
console.log(JSON.stringify(tpl).slice(0, 300))

step('ae_run_jsx kit:true (scene kit helpers)')
const kit = await call('ae_run_jsx', {
  kit: true,
  code: `
    var c = kitEnsureComp('KitCheck_' + (new Date().getTime()), 640, 360, 2, 25, [0,0,0]);
    var t = kitText(c, '标题', '测试', { size: 60, font: 'MicrosoftYaHei', x: 320, y: 180 });
    var s = kitSolid(c, '底', 640, 360, [0.8,0.1,0.1]);
    kitKey(t, 'ADBE Transform Group/ADBE Scale', [0, 1], [[0,0], [100,100]], { influence: 33 });
    var kp = kitProp(t, 'ADBE Transform Group/ADBE Scale');
    ({ comp: String(c.name), layers: Number(c.numLayers), text: String(t.name), keys: Number(kp.numKeys) })
  `,
})
assert.equal(kit.ok, true, JSON.stringify(kit))
assert.ok(kit.result.layers >= 2, JSON.stringify(kit.result))
assert.equal(kit.result.keys, 2, JSON.stringify(kit.result))
console.log(JSON.stringify(kit.result))

step('extension/bytes mismatch rejected before AE opens a modal')
mkdirSync(join(ws, '临时'), { recursive: true })
writeFileSync(join(ws, '临时', 'fake.png'), Buffer.from('this is not a png'))
await assert.rejects(
  () => call('ae_apply', { ops: [{ kind: 'import', path: '临时/fake.png' }] }),
  /not PNG/u,
)
rmSync(join(ws, '临时', 'fake.png'), { force: true })
console.log('rejected as expected')
step('ae_find_audio empty result is not an error')
let none = null
for (let attempt = 1; attempt <= 3 && none === null; attempt += 1) {
  try {
    none = await call('ae_find_audio', { query: 'gong', count: 1, min_duration: 5000, max_duration: 6000 })
  } catch (error) {
    if (attempt === 3) { console.log('network unavailable, search check skipped:', String(error).slice(0, 120)) }
    else await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}
if (none !== null) {
  assert.equal(none.count, 0, JSON.stringify(none))
  assert.match(String(none.note), /no .* result/ui)
  console.log(JSON.stringify(none))
}

step('ae_organize removes empty bins')
const org = await call('ae_organize', { removeEmpty: false, removeEmptyBins: true })
assert.ok(typeof org.binsRemoved === 'number', JSON.stringify(org))
console.log(JSON.stringify(org))

step('ae_audio_wav + ae_beat_map')
const cand = join(ws, 'AE', '素材库', '音频', '_候选')
const mp3 = readdirSync(cand).find((name) => /音乐_.*\.mp3$/u.test(name))
assert.ok(mp3, 'need a music mp3 under 素材库/音频/_候选')
const wav = await call('ae_audio_wav', { path: join('AE', '素材库', '音频', '_候选', mp3) })
assert.ok(existsSync(wav.path), JSON.stringify(wav))
const beat = await call('ae_beat_map', { path: wav.path })
assert.ok(beat.bpm > 0, JSON.stringify(beat))
console.log(JSON.stringify({ wav: wav.path, template: wav.template, bpm: beat.bpm, beats: beat.beats.length }))

step('relink-folder')
const libDir = join(ws, '临时', 'fixes-src')
const copyDir = join(ws, '临时', 'fixes-copy')
mkdirSync(libDir, { recursive: true })
mkdirSync(copyDir, { recursive: true })
const libRoot = join(ws, 'AE', '素材库')
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = join(dir, entry.name)
  return entry.isDirectory() ? walk(full) : [full]
})
const pngPath = walk(libRoot).find((file) => /\.(jpg|jpeg)$/iu.test(file)) ?? null
assert.ok(pngPath, 'need an image in 素材库 for the relink check')
copyFileSync(pngPath, join(libDir, 'relink_probe.jpg'))
copyFileSync(join(libDir, 'relink_probe.jpg'), join(copyDir, 'relink_probe.jpg'))
await call('ae_apply', { ops: [{ kind: 'newComp', name: 'RelinkCheck', width: 320, height: 180, duration: 2, fps: 25 }] })
await call('ae_apply', { ops: [{ kind: 'footage', comp: 'RelinkCheck', path: join('临时', 'fixes-src', 'relink_probe.jpg') }] })
const relinked = await call('ae_footage_ops', { action: 'relink-folder', path: join('临时', 'fixes-copy') })
assert.ok(relinked.replaced >= 1, JSON.stringify(relinked))
console.log(JSON.stringify(relinked))

step('preflight reports emptyBins')
const pre = await call('ae_preflight')
assert.ok(Array.isArray(pre.emptyBins), JSON.stringify(pre))
console.log(JSON.stringify({ emptyBins: pre.emptyBins.length, missingFootage: pre.missingFootage.length }))

step('cleanup')
if (!KEEP) {
  await call('ae_run_jsx', {
    code: `var n=0; for (var i=app.project.numItems;i>=1;i--){var it=app.project.item(i); if ((it instanceof CompItem) && (it.name.indexOf('KitCheck')===0||it.name.indexOf('RelinkCheck')===0)){it.remove(); n++;}} n`,
  })
}

console.log('\nLIVE FIXES OK: templates probe, scene kit, organise bins, audio->wav->bpm, relink-folder, empty search')
