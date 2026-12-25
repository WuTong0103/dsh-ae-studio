// Standalone smoke test for the AE bridge (no DSH involved).
//   node test/bridge-smoke.mjs [workspaceDir]
// Launches AE through the bridge, runs ping/status/apply/inspect/save/preview,
// prints evidence and leaves AE running unless --quit is passed.
import { mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  detectAfterEffects,
  launchBridge,
  probeBridge,
  sendCommand,
  killBridge,
  tailLog,
} from '../lib/ae-bridge.js'
import { fileURLToPath } from 'node:url'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const workspace = process.argv[2] ?? join(DEFAULT_WORKSPACE, '.ae-test')
const shouldQuit = process.argv.includes('--quit')
mkdirSync(workspace, { recursive: true })

const log = (...args) => console.log(...args)
const json = (value) => JSON.stringify(value, null, 2)

const detected = detectAfterEffects()
log('detected AE:', json(detected))
if (!detected) {
  console.error('After Effects not found; aborting.')
  process.exit(2)
}

const started = Date.now()
const launched = await launchBridge({
  workspace,
  config: { aeExecutable: '' },
  timeoutMs: 240000,
  pollMs: 100,
})
log(`bridge ready in ${((Date.now() - started) / 1000).toFixed(1)}s`, json(launched.ready))

const ping = await sendCommand(workspace, 'ping', {}, { timeoutMs: 30000 })
log('ping:', json({ ok: ping.ok, data: ping.data, ms: ping.ms }))

const status = await sendCommand(workspace, 'status', {}, { timeoutMs: 30000 })
log('status:', json(status.data))

const apply = await sendCommand(
  workspace,
  'apply',
  {
    ops: [
      { kind: 'newComp', name: 'SmokeComp', width: 1280, height: 720, duration: 4, fps: 25 },
      { kind: 'solid', comp: 'SmokeComp', name: 'BG', color: [0.08, 0.1, 0.16] },
      {
        kind: 'text',
        comp: 'SmokeComp',
        name: 'Title',
        text: 'DSH × AE',
        size: 96,
        color: [1, 0.82, 0.3],
        position: [640, 380],
      },
      {
        kind: 'keyframes',
        comp: 'SmokeComp',
        layer: 'Title',
        property: 'Transform/Opacity',
        keys: [
          { t: 0, v: 0 },
          { t: 1, v: 100 },
        ],
      },
      {
        kind: 'keyframes',
        comp: 'SmokeComp',
        layer: 'Title',
        property: 'Transform/Position',
        keys: [
          { t: 0, v: [640, 460] },
          { t: 1, v: [640, 380] },
        ],
      },
    ],
  },
  { timeoutMs: 120000 },
)
log('apply:', json(apply))

const inspect = await sendCommand(workspace, 'inspect', { target: 'comp', comp: 'SmokeComp' }, { timeoutMs: 60000 })
log('inspect:', json(inspect.data))

const aep = join(workspace, 'smoke.aep')
const save = await sendCommand(workspace, 'save', { path: aep, overwrite: true }, { timeoutMs: 120000 })
log('save:', json({ ok: save.ok, data: save.data, error: save.error }))

const png = join(workspace, 'smoke-frame.png')
const preview = await sendCommand(workspace, 'preview', { comp: 'SmokeComp', time: 1, path: png }, { timeoutMs: 120000 })
log('preview:', json({ ok: preview.ok, data: preview.data, error: preview.error }))

if (preview.ok) {
  log('png bytes:', statSync(png).size)
}

log('bridge after run:', json(probeBridge(workspace)))

if (shouldQuit) {
  const quit = await sendCommand(workspace, 'quit', { save: false }, { timeoutMs: 20000 }).catch((error) => ({ ok: false, error: String(error) }))
  log('quit:', json(quit))
  await new Promise((done) => setTimeout(done, 3000))
  log('after quit:', json(probeBridge(workspace)))
  killBridge(workspace)
} else {
  log('AE left running. Log tail:\n' + tailLog(workspace, 1200))
}
