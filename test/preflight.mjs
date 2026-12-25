// Syntax pre-flight: generate bootstrap.jsx and let Windows JScript (ES3)
// parse it. A syntax error means AE would show a blocking modal dialog, so we
// catch it before launching After Effects.
//   node test/preflight.mjs [workspaceDir]
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { writeBootstrap } from '../lib/ae-bridge.js'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const DEFAULT_WORKSPACE = fileURLToPath(new URL('../../../', import.meta.url))

const workspace = process.argv[2] ?? join(DEFAULT_WORKSPACE, '.ae-test')
mkdirSync(workspace, { recursive: true })
const file = writeBootstrap(workspace, { session: 'preflight', pollMs: 100 })
const result = spawnSync('cscript', ['//nologo', '//E:JScript', file], { encoding: 'utf8' })
const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
console.log('bootstrap:', file)
console.log('cscript exit:', result.status)
console.log(output.trim().split(/\r?\n/u).slice(0, 4).join('\n'))

const syntaxError = /Syntax|syntax|语法|invalid character|expected/i.test(output) && /\(\d+,\s*\d+\)/u.test(output)
if (syntaxError && /Syntax|语法/i.test(output)) {
  console.error('\nPRE-FLIGHT FAILED: syntax error in generated bootstrap.jsx')
  process.exit(1)
}
console.log('\nPRE-FLIGHT OK: no syntax error (runtime error "File is undefined" is expected under JScript)')
