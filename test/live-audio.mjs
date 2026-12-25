// Live check for ae_find_audio: real Freesound search + download + CSV record.
// Needs a token in %USERPROFILE%\.dsh-ae\freesound.token or FREESOUND_TOKEN.
//
//   node --import ./test/stubs/register.mjs test/live-audio.mjs [workspace]
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const args = process.argv.slice(2)
const WORKSPACE = args.find((value) => !value.startsWith('--')) ?? DEFAULT_WORKSPACE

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

const plugin = await import(`../index.js?audio=${Date.now()}`)
const tools = new Map()
plugin.apply({ tools: { register(tool) { tools.set(tool.name, tool) } }, skills: { register() {} } }, CONFIG)
const exec = { agent: { id: 'session-test-audio', session: { header: { cwd: WORKSPACE } } } }
const call = (name, params = {}) => tools.get(name).execute(params, exec)

const result = await call('ae_find_audio', {
  query: 'chinese gong',
  kind: '音效',
  license: 'cc0',
  count: 1,
  max_duration: 60,
})
assert.equal(result.count >= 1, true, JSON.stringify(result))
const first = result.downloaded[0]
const file = join(result.folder, first.file)
assert.equal(existsSync(file), true, file)
assert.match(first.license, /^CC0$/u)
const record = readFileSync(result.record, 'utf8')
assert.ok(record.includes(first.file), 'CSV must record the downloaded file')
console.log(JSON.stringify({ folder: result.folder, record: result.record, downloaded: result.downloaded }, null, 2))
console.log('\nLIVE AUDIO OK: Freesound search, CC0 filter, download, CSV record')
