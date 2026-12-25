// Structured tool-event log + error classification.
//
// Every tool call appends one JSON line to <stateRoot>/logs/events.jsonl so a
// failed run can be reconstructed without reading the free-form bridge log.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const PATTERNS = [
  [/owned by another DSH session/u, 'NOT_OWNER'],
  [/must stay inside the dsh session workspace/u, 'PATH_OUTSIDE_WORKSPACE'],
  [/already exists/u, 'ALREADY_EXISTS'],
  [/does not exist|not found/u, 'NOT_FOUND'],
  [/模式对话框|模态对话框|modal dialog|等待回应|无法运行脚本/u, 'MODAL_BLOCKED'],
  [/timed out|timeout/u, 'TIMEOUT'],
  [/bridge is not running|heartbeat lost|stopped answering/u, 'BRIDGE_DOWN'],
  [/must be a non-empty|pass exactly one|must end with|needs numeric|is required|invalid /u, 'BAD_INPUT'],
  [/unknown template|unsupported/u, 'UNSUPPORTED'],
]

export function classifyError(error) {
  const message = error instanceof Error ? error.message : String(error)
  for (const [pattern, code] of PATTERNS) {
    if (pattern.test(message)) return code
  }
  return 'TOOL_ERROR'
}

export function logEvent(root, event) {
  try {
    const dir = join(root, 'logs')
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'events.jsonl'), `${JSON.stringify(event)}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

export function readEvents(root, { limit = 50, tool = null, failuresOnly = false } = {}) {
  const file = join(root, 'logs', 'events.jsonl')
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const rows = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      /* skip a torn line */
    }
  }
  return rows
    .filter((row) => (tool ? row.tool === tool : true))
    .filter((row) => (failuresOnly ? row.ok === false : true))
    .slice(-Math.max(1, limit))
}
