// Heuristic "is the text still live?" check for .ai / .eps / .pdf.
//
// Illustrator saves PDF-compatible files. Outlined text is stored as vector
// paths, while live text keeps font resources (/BaseFont) and text-showing
// operators (Tj / TJ / Tf) in its content streams. Content streams are often
// Flate-compressed, so each stream is inflated before it is searched. This is a
// heuristic: it can flag a file that merely embeds a font, and it cannot see
// text inside nested placed artwork.
import { inflateSync } from 'node:zlib'

const FONT_RE = /\/BaseFont\s*\/([^\s/<>[\]()]+)/gu
const TEXT_OP_RE = /(?:^|[\s\]>])BT[\s]|\bTj\b|\bTJ\b|\bTf\b/u
const TEXT_OP_RE_STRICT = /(?:^|\s)BT(?:\s|$)/u

export function scanIllustrator(buffer) {
  const text = buffer.toString('latin1')
  const fonts = new Set()
  for (const match of text.matchAll(FONT_RE)) fonts.add(match[1].replace(/^#([0-9A-Fa-f]{2})/u, (_, hex) => String.fromCharCode(parseInt(hex, 16))))

  let hasTextOps = false
  let decodedStreams = 0
  let failedStreams = 0
  let index = 0
  while (index < text.length) {
    const streamAt = text.indexOf('stream', index)
    if (streamAt < 0) break
    let dataStart = streamAt + 'stream'.length
    if (text[dataStart] === '\r') dataStart += 1
    if (text[dataStart] === '\n') dataStart += 1
    const endAt = text.indexOf('endstream', dataStart)
    if (endAt < 0) break
    index = endAt + 'endstream'.length
    if (!/FlateDecode/u.test(text.slice(Math.max(0, streamAt - 400), streamAt))) continue
    const chunk = buffer.subarray(dataStart, endAt)
    try {
      const decoded = inflateSync(chunk).toString('latin1')
      decodedStreams += 1
      if (TEXT_OP_RE.test(decoded) && TEXT_OP_RE_STRICT.test(decoded)) hasTextOps = true
    } catch {
      failedStreams += 1
    }
  }

  const hasFonts = fonts.size > 0 || /\/Type\s*\/Font/u.test(text)
  const verdict = hasTextOps ? 'live-text-likely' : hasFonts ? 'font-resource-only' : 'outlined-or-no-text'
  return {
    hasFonts,
    hasTextOperators: hasTextOps,
    fonts: [...fonts].slice(0, 20),
    decodedStreams,
    failedStreams,
    verdict,
  }
}
