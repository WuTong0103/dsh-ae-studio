// ============================================================================
// dsh-ae-studio — Node side of the After Effects bridge
// ----------------------------------------------------------------------------
// One bridge per DSH session workspace:
//
//   <workspace>/.ae-bridge/
//     bootstrap.jsx        generated from lib/ae-bootstrap.jsx (ES3, runs in AE)
//     session.json         { session, pid, exe, startedAt }
//     heartbeat.json       refreshed by AE every ~1.5s while the bridge is alive
//     inbox/cmd-<id>.json  host → AE
//     outbox/res-<id>.json AE → host
//     logs/bootstrap.log   AE-side log
//
// The bridge is deliberately dumb: files in, files out, one command at a
// time. AE cannot be interrupted once a script starts, so every command has
// an explicit deadline and the caller is told when the deadline was not a
// hard interruption.
// ============================================================================
import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, dirname, isAbsolute, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const LIB_ROOT = dirname(fileURLToPath(import.meta.url))
const TEMPLATE_PATH = join(LIB_ROOT, 'ae-bootstrap.jsx')

const HEARTBEAT_STALE_MS = 8000
const POLL_INTERVAL_MS = 60
const RESULT_PARSE_GRACE_MS = 1500

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// Where the bridge lives. Empty stateDir means one shared, user-level bridge:
// every DSH session and every workspace talks through the same AE instance.
// An absolute path pins it; a relative path keeps the legacy per-workspace
// layout (`<workspace>/<dir>`).
let stateDir = ''

/** Point the bridge at <dir> (absolute), <workspace>/<dir> (relative) or the
 * shared default when empty. */
export function setStateDir(value) {
  stateDir = typeof value === 'string' ? value.trim().replace(/[\\/]+$/u, '') : ''
}

function resolveStateRoot(workspace) {
  if (!stateDir) return join(homedir(), '.dsh-ae')
  if (isAbsolute(stateDir)) return stateDir
  return join(workspace, stateDir)
}

/** Resolved folders for the bridge and for ae_undo backups. */
export function statePaths(workspace) {
  const root = resolveStateRoot(workspace)
  return { root, bridge: join(root, 'bridge'), backups: join(root, 'backups') }
}

// ---- ownership --------------------------------------------------------------

/** Read the session that currently owns this bridge. */
export function readOwner(workspace) {
  try {
    const raw = readFileSync(join(bridgePaths(workspace).root, 'owner.json'), 'utf8')
    const value = JSON.parse(raw)
    return value && typeof value.session === 'string' ? value : null
  } catch {
    return null
  }
}

/** Claim the bridge for `session`; returns the previous owner. */
export function claimOwner(workspace, session, data = {}) {
  const root = bridgePaths(workspace).root
  mkdirSync(root, { recursive: true })
  const previous = readOwner(workspace)
  writeFileSync(
    join(root, 'owner.json'),
    JSON.stringify({ session, workspace: data.workspace ?? null, cwd: data.cwd ?? null, at: Date.now() }, null, 2),
    'utf8',
  )
  return previous
}

export function bridgePaths(workspace) {
  const root = statePaths(workspace).bridge
  return {
    root,
    bootstrap: join(root, 'bootstrap.jsx'),
    session: join(root, 'session.json'),
    heartbeat: join(root, 'heartbeat.json'),
    inbox: join(root, 'inbox'),
    outbox: join(root, 'outbox'),
    logs: join(root, 'logs'),
    logFile: join(root, 'logs', 'bootstrap.log'),
  }
}

let lastSweepAt = 0

/** Drop stale mailbox files and leaked contact-sheet frames (throttled). */
export function sweepBridge(workspace, { force = false } = {}) {
  if (!force && Date.now() - lastSweepAt < 60000) return 0
  lastSweepAt = Date.now()
  const paths = bridgePaths(workspace)
  const rules = [
    [paths.inbox, /^cmd-.*\.json$/u, 60 * 60 * 1000],
    [paths.outbox, /^res-.*\.json$/u, 15 * 60 * 1000],
    [join(paths.root, 'contact'), /\.png$/u, 60 * 60 * 1000],
  ]
  let removed = 0
  const now = Date.now()
  for (const [dir, pattern, maxAge] of rules) {
    let names = []
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!pattern.test(name)) continue
      const full = join(dir, name)
      try {
        if (now - statSync(full).mtimeMs > maxAge) {
          rmSync(full, { force: true })
          removed += 1
        }
      } catch {
        /* locked: next sweep retries */
      }
    }
  }
  return removed
}

export function ensureBridgeDirs(workspace) {
  const paths = bridgePaths(workspace)
  mkdirSync(paths.inbox, { recursive: true })
  mkdirSync(paths.outbox, { recursive: true })
  mkdirSync(paths.logs, { recursive: true })
  sweepBridge(workspace)
  return paths
}

function toForwardSlashes(value) {
  return String(value).replace(/\\/gu, '/')
}

export function writeBootstrap(workspace, { session, pollMs = 120, generation = randomUUID() }) {
  const paths = ensureBridgeDirs(workspace)
  const template = readFileSync(TEMPLATE_PATH, 'utf8')
  const source = template
    .replaceAll('@@BRIDGE_DIR@@', toForwardSlashes(paths.root))
    .replaceAll('@@SESSION@@', session)
    .replaceAll('@@GENERATION@@', generation)
    .replaceAll('@@POLL_MS@@', String(Math.max(30, Number(pollMs) || 120)))
  /* A syntax error in the poller pops a modal inside AE and wedges the bridge
   * with no UI answer; refuse to inject a broken script instead. */
  try {
    // eslint-disable-next-line no-new-func
    new Function(source)
  } catch (error) {
    throw new Error(`bootstrap syntax error, refusing to inject: ${error.message}`)
  }
  writeFileSync(paths.bootstrap, source, 'utf8')
  // The poller reads this on every heartbeat/ready write, so a poller installed
  // by an earlier DSH session adopts the current session id after re-injection.
  writeFileSync(join(paths.root, 'session.txt'), session, 'utf8')
  // A newer generation makes any poller injected earlier go inert.
  writeFileSync(join(paths.root, 'generation.txt'), generation, 'utf8')
  return paths.bootstrap
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function readSession(workspace) {
  return readJson(bridgePaths(workspace).session)
}

/** Merge a patch into session.json (e.g. remember the saved .aep path). */
export function updateSession(workspace, patch) {
  const paths = bridgePaths(workspace)
  const current = readJson(paths.session) ?? {}
  const next = { ...current, ...patch }
  try {
    writeFileSync(paths.session, JSON.stringify(next, null, 2), 'utf8')
  } catch {
    /* session metadata is advisory; never fail a tool for it */
  }
  return next
}

export function readHeartbeat(workspace) {
  return readJson(bridgePaths(workspace).heartbeat)
}

export function bridgeAgeMs(workspace) {
  const heartbeat = readHeartbeat(workspace)
  if (!heartbeat || typeof heartbeat.ts !== 'number') return null
  return Date.now() - heartbeat.ts
}

export function isBridgeAlive(workspace, { staleMs = HEARTBEAT_STALE_MS } = {}) {
  const age = bridgeAgeMs(workspace)
  return age !== null && age <= staleMs
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

export function tailLog(workspace, maxChars = 2500) {
  try {
    const text = readFileSync(bridgePaths(workspace).logFile, 'utf8')
    return text.length <= maxChars ? text : text.slice(-maxChars)
  } catch {
    return ''
  }
}

/** Remove stale command/result files so a new session starts clean. */
export function clearBridgeQueues(workspace) {
  const paths = bridgePaths(workspace)
  for (const dir of [paths.inbox, paths.outbox]) {
    let entries = []
    try {
      entries = readdirSync(dir)
    } catch {
      entries = []
    }
    for (const entry of entries) {
      if (/^cmd-.*\.json$/u.test(entry) || /^res-.*\.json$/u.test(entry) || /^ready\.json$/u.test(entry)) {
        try {
          rmSync(join(dir, entry), { force: true })
        } catch {
          /* ignore */
        }
      }
    }
  }
  for (const file of [paths.heartbeat]) {
    try {
      rmSync(file, { force: true })
    } catch {
      /* ignore */
    }
  }
}

/** Prune result files older than 15 minutes; keeps the folder from growing. */
export function pruneBridgeQueues(workspace) {
  const paths = bridgePaths(workspace)
  const cutoff = Date.now() - 15 * 60 * 1000
  for (const dir of [paths.outbox]) {
    let entries = []
    try {
      entries = readdirSync(dir)
    } catch {
      entries = []
    }
    for (const entry of entries) {
      const full = join(dir, entry)
      try {
        if (statSync(full).mtimeMs < cutoff && /^res-.*\.json$/u.test(entry)) rmSync(full, { force: true })
      } catch {
        /* ignore */
      }
    }
  }
}

// ---------------------------------------------------------------- discovery

const AE_DIR_PREFIX = /^adobe after effects/iu

function directoryChildren(root) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

function versionScore(name) {
  const match = /(\d{2,4})/u.exec(name)
  return match ? Number(match[1]) : 0
}

/** Drive roots that exist on this machine (Windows only; other OSes: none). */
function existingWindowsDrives() {
  if (process.platform !== 'win32') return []
  const drives = []
  for (let code = 65; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`
    try {
      if (existsSync(root)) drives.push(root)
    } catch {
      /* unreadable drive (empty optical / disconnected network): skip */
    }
  }
  return drives
}

/** Candidate install roots, in priority order.
 *  Extra roots can be supplied with DSH_AE_ROOT (semicolon-separated); the
 *  drive letters are discovered at runtime rather than hard-coded. */
export function candidateAeRoots() {
  const env = process.env
  const roots = []
  if (env.DSH_AE_ROOT) roots.push(...String(env.DSH_AE_ROOT).split(';').map((part) => part.trim()).filter(Boolean))
  for (const drive of existingWindowsDrives()) roots.push(join(drive, 'RuanJian', 'adobe'))
  roots.push(
    env.ProgramFiles ? join(env.ProgramFiles, 'Adobe') : '',
    env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'Adobe') : '',
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Adobe') : '',
  )
  return roots.filter((value) => typeof value === 'string' && value.trim() !== '')
}

/** Find the newest AfterFX.exe / aerender.exe under the known install roots. */
export function detectAfterEffects() {
  for (const root of candidateAeRoots()) {
    const dirs = directoryChildren(root)
      .filter((name) => AE_DIR_PREFIX.test(name))
      .sort((a, b) => versionScore(b) - versionScore(a))
    for (const dir of dirs) {
      const support = join(root, dir, 'Support Files')
      const afterfx = join(support, 'AfterFX.exe')
      if (existsSync(afterfx)) {
        const aerender = join(support, 'aerender.exe')
        return {
          root: join(root, dir),
          afterfx,
          aerender: existsSync(aerender) ? aerender : null,
          version: dir,
          source: 'auto-detected',
        }
      }
    }
  }
  return null
}

export function resolveAeRuntime(config, workspace) {
  const configured = String(config.aeExecutable ?? '').trim()
  if (configured !== '' && existsSync(configured)) {
    const support = dirname(configured)
    const aerender = join(support, 'aerender.exe')
    const detected = detectAfterEffects()
    return {
      afterfx: configured,
      aerender: existsSync(aerender) ? aerender : detected?.aerender ?? null,
      root: dirname(support),
      version: detected?.version ?? null,
      source: 'config',
      workspace,
    }
  }
  const detected = detectAfterEffects()
  if (!detected) return null
  return { ...detected, workspace }
}

// ------------------------------------------------------------------- launch

export function readReady(workspace) {
  return readJson(join(bridgePaths(workspace).outbox, 'ready.json'))
}

export async function waitForReady(workspace, { timeoutMs = 180000, session, pid } = {}) {
  const started = Date.now()
  const paths = bridgePaths(workspace)
  while (Date.now() - started < timeoutMs) {
    const ready = readReady(workspace)
    if (ready && (session === undefined || ready.session === session)) return ready
    const heartbeat = readHeartbeat(workspace)
    if (heartbeat && (session === undefined || heartbeat.session === session)) return heartbeat
    // Fail fast only for the process THIS launch is waiting on: session.json may
    // still describe an older, already-dead instance.
    const expectedPid = pid ?? readSession(workspace)?.pid
    if (expectedPid && Date.now() - started > 5000 && !processAlive(expectedPid)) {
      throw new Error(
        `After Effects exited before the bridge answered (pid ${expectedPid}). Log tail:\n${tailLog(workspace)}`,
      )
    }
    await sleep(150)
  }
  throw new Error(
    `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for the AE bridge in ${paths.root}.\n` +
      'Common causes: (1) AE is showing a modal dialog — crash-recovery ("崩溃修复选项"), safe mode, ' +
      'or "scripting plug-in not installed" — click Continue/继续 and call ae_launch again; ' +
      '(2) AE is still starting (cold start can take a minute); ' +
      `(3) the injected script hit a syntax error. Log tail:\n${tailLog(workspace)}`,
  )
}

/** Running AfterFX.exe processes (pid + start time), via tasklist. */
export function listAeProcesses() {
  const result = spawnSync('tasklist', ['/FI', 'IMAGENAME eq AfterFX.exe', '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    windowsHide: true,
  })
  const text = `${result.stdout ?? ''}`
  const rows = []
  for (const line of text.split(/\r?\n/u)) {
    const match = /^"([^"]+)","(\d+)"/u.exec(line.trim())
    if (match) rows.push({ image: match[1], pid: Number(match[2]) })
  }
  return rows
}

function waitForProcess({ timeoutMs = 90000 } = {}) {
  const started = Date.now()
  return new Promise((done) => {
    const tick = () => {
      const rows = listAeProcesses()
      if (rows.length > 0) {
        done(rows)
        return
      }
      if (Date.now() - started > timeoutMs) {
        done([])
        return
      }
      setTimeout(tick, 400)
    }
    tick()
  })
}

/** Main window title of a pid ("tasklist /v" last CSV field); empty while AE is still initialising. */
export function aeWindowTitle(pid) {
  const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/V', '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    windowsHide: true,
  })
  const line = String(result.stdout ?? '').trim().split(/\r?\n/u)[0] ?? ''
  const fields = []
  for (const match of line.matchAll(/"([^"]*)"/gu)) fields.push(match[1])
  return fields.length >= 2 ? fields[fields.length - 1] : ''
}

function waitForAeWindow(pid, { timeoutMs = 90000 } = {}) {
  const started = Date.now()
  return new Promise((done) => {
    const tick = () => {
      const title = aeWindowTitle(pid)
      if (title !== '' || Date.now() - started > timeoutMs) {
        done(title)
        return
      }
      setTimeout(tick, 400)
    }
    tick()
  })
}

/**
 * Hand bootstrap.jsx to the RUNNING After Effects by launching the same exe
 * with -r: AE is a single-instance app, so the new process forwards the script
 * to the open instance and exits. Starting AE itself with -r is NOT used: a
 * cold `-r` launch runs the script and then quits AE.
 */
export function injectBootstrap(exe, bootstrapPath, { timeoutMs = 60000 } = {}) {
  // -noui: the forwarded helper must not open a window. Without it AE shows
  // "无法执行脚本。未安装脚本增效工具。" from the short-lived second process.
  const result = spawnSync(exe, ['-noui', '-r', bootstrapPath], {
    cwd: dirname(exe),
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  })
  return {
    code: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
    error: result.error ? String(result.error.message ?? result.error) : null,
  }
}

let lastRepairAt = 0

/** Re-inject the bootstrap into the already-running AE. A modal dialog can stop
 * the scheduled poller while the process stays alive; re-injection restores it
 * once the dialog is gone. Throttled so a stuck command cannot spawn a flood. */
export function repairBridge(workspace) {
  const session = readSession(workspace)
  const paths = bridgePaths(workspace)
  if (!session?.exe || !session?.pid || !processAlive(session.pid)) {
    return { repaired: false, reason: 'no live AE session' }
  }
  if (Date.now() - lastRepairAt < 20000) {
    return { repaired: false, reason: 'throttled' }
  }
  lastRepairAt = Date.now()
  const injected = injectBootstrap(session.exe, paths.bootstrap, { timeoutMs: 30000 })
  const age = bridgeAgeMs(workspace)
  return { repaired: age !== null && age < 5000, injected }
}

export async function launchBridge({
  workspace,
  config,
  timeoutMs = 180000,
  pollMs = 120,
  session = randomUUID(),
}) {
  const runtime = resolveAeRuntime(config, workspace)
  if (!runtime) {
    throw new Error(
      'After Effects executable not found. Set aeExecutable in the ae-studio plugin config. ' +
        `Probed roots: ${candidateAeRoots().join(' | ')}`,
    )
  }
  const paths = ensureBridgeDirs(workspace)
  clearBridgeQueues(workspace)
  writeBootstrap(workspace, { session, pollMs })

  let processes = listAeProcesses()
  // A quit that is still tearing down keeps the single-instance slot: a -r
  // forwarded to it starts the bootstrap, reports ready, then dies with the
  // old instance. Wait for the dust to settle before launching or injecting.
  if (processes.length > 0 && !isBridgeAlive(workspace)) {
    const settleUntil = Date.now() + 10000
    while (Date.now() < settleUntil) {
      await sleep(400)
      if (isBridgeAlive(workspace)) break
      processes = listAeProcesses()
      if (processes.length === 0) break
    }
  }
  let spawnedPid = null
  let injection = null
  let ready = null
  if (processes.length === 0) {
    // Cold start: AE runs the bootstrap itself at startup (verified: a correct
    // script keeps AE open when it sets app.exitAfterLaunchAndEval = false).
    // No second forwarding process, therefore no "scripting plug-in not
    // installed" dialog and no injection/initialisation race.
    const child = spawn(runtime.afterfx, ['-r', paths.bootstrap], {
      cwd: dirname(runtime.afterfx),
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    child.unref()
    spawnedPid = child.pid
    processes = await waitForProcess({ timeoutMs: Math.min(timeoutMs, 120000) })
    if (processes.length === 0) {
      throw new Error('After Effects did not start (no AfterFX.exe process appeared).')
    }
    const coldPid = processes[0].pid ?? spawnedPid
    // Record the new pid BEFORE waiting: session.json may still describe the
    // previous (dead) instance, and waitForReady uses it for fail-fast checks.
    writeFileSync(
      paths.session,
      JSON.stringify(
        { session, startedAt: new Date().toISOString(), exe: runtime.afterfx, pid: coldPid, workspace, projectFile: null },
        null,
        2,
      ),
      'utf8',
    )
    ready = await waitForReady(workspace, { timeoutMs, session, pid: coldPid })
    if (!ready) throw new Error('AE started but the bootstrap never reported ready.')
    return { pid: coldPid, session, ready, runtime, bootstrap: paths.bootstrap, injection: null }
  }

  const pid = processes[0].pid ?? spawnedPid
  writeFileSync(
    paths.session,
    JSON.stringify(
      { session, startedAt: new Date().toISOString(), exe: runtime.afterfx, pid, workspace, projectFile: null },
      null,
      2,
    ),
    'utf8',
  )

  // AE is already running (started by the user or by an earlier session):
  // inject into it. A cold AE can miss the first injection while it is still
  // initialising, so retry a couple of times.
  const attempts = 3
  for (let attempt = 0; attempt < attempts && ready === null; attempt += 1) {
    injection = injectBootstrap(runtime.afterfx, paths.bootstrap)
    try {
      ready = await waitForReady(workspace, { timeoutMs: Math.min(30000, timeoutMs), session, pid })
    } catch (error) {
      if (attempt === attempts - 1) throw error
      await sleep(1200)
    }
  }
  return { pid, session, ready, runtime, bootstrap: paths.bootstrap, injection }
}

// ----------------------------------------------------------------- commands

let queue = Promise.resolve()
let sequence = 0

function nextCommandId() {
  sequence = (sequence + 1) % 10000
  return `${String(Date.now()).padStart(13, '0')}-${String(sequence).padStart(4, '0')}`
}

function writeAtomic(path, text) {
  const temp = `${path}.tmp`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, path)
}

/** Serializes one bridge command; AE can only execute one at a time anyway. */
export function sendCommand(workspace, op, payload = {}, { timeoutMs = 120000 } = {}) {
  const run = async () => {
    if (!isBridgeAlive(workspace)) {
      throw new Error(
        'AE bridge is not running (no fresh heartbeat). Call ae_status; if AE is closed call ae_launch, ' +
          'or if AE is open without the bridge, restart it through ae_launch.',
      )
    }
    const paths = bridgePaths(workspace)
    const id = nextCommandId()
    const commandPath = join(paths.inbox, `cmd-${id}.json`)
    const body = JSON.stringify({ id, op, payload, ts: Date.now() })
    // ES3 eval() chokes on raw U+2028/U+2029, which JSON.stringify leaves intact.
    writeAtomic(commandPath, body.replace(/\u2028/g, "\u005cu2028").replace(/\u2029/g, "\u005cu2029"))
    const started = Date.now()
    let parseFailures = 0
    let repairAttempted = false
    while (Date.now() - started < timeoutMs) {
      const resultPath = join(paths.outbox, `res-${id}.json`)
      if (existsSync(resultPath)) {
        try {
          const raw = readFileSync(resultPath, 'utf8')
          const result = JSON.parse(raw)
          try {
            rmSync(resultPath, { force: true })
          } catch {
            /* ignore */
          }
          return { ...result, durationMs: Date.now() - started }
        } catch {
          parseFailures += 1
          if (parseFailures * POLL_INTERVAL_MS > RESULT_PARSE_GRACE_MS) {
            throw new Error(`AE wrote an unreadable result for ${op}: ${resultPath}`)
          }
        }
      }
      if (!isBridgeAlive(workspace) && Date.now() - started > 3000) {
        // A long ExtendScript blocks the poller and therefore the heartbeat.
        // While the AE process is alive, keep waiting for the result file: any
        // op may legitimately run longer than the heartbeat window (contact
        // sheets, big imports, preflight, renders). The command's own timeout
        // remains the stop condition for a genuinely wedged AE.
        if (listAeProcesses().length > 0) {
          if (!repairAttempted && Date.now() - started > 6000) {
            repairAttempted = true
            try {
              repairBridge(workspace)
            } catch {
              /* best effort */
            }
          }
          await sleep(POLL_INTERVAL_MS)
          continue
        }
        throw new Error(
          `AE stopped answering during "${op}" (heartbeat lost). The script may still be running inside AE. ` +
            `Log tail:\n${tailLog(workspace)}`,
        )
      }
      await sleep(POLL_INTERVAL_MS)
    }
    throw new Error(
      `"${op}" timed out after ${Math.round(timeoutMs / 1000)}s. ExtendScript cannot be interrupted from outside: ` +
        `AE may still be executing it (a modal dialog also produces this). Log tail:\n${tailLog(workspace)}`,
    )
  }
  const scheduled = queue.then(run, run)
  queue = scheduled.catch(() => {})
  return scheduled
}

/** Lightweight liveness probe that does not queue behind long commands. */
export function probeBridge(workspace) {
  const heartbeat = readHeartbeat(workspace)
  const session = readSession(workspace)
  const age = bridgeAgeMs(workspace)
  return {
    alive: age !== null && age <= HEARTBEAT_STALE_MS,
    ageMs: age,
    heartbeat,
    session,
    processRunning: session ? processAlive(session.pid) : false,
    bootstrap: bridgePaths(workspace).bootstrap,
    root: bridgePaths(workspace).root,
  }
}

export function killBridge(workspace) {
  const session = readSession(workspace)
  if (!session || !processAlive(session.pid)) return { killed: false, pid: session?.pid ?? null }
  try {
    process.kill(session.pid)
  } catch {
    /* ignore */
  }
  return { killed: true, pid: session.pid }
}
