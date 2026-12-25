// Minimal dependency-free PNG decode/encode + pixel diff.
//
// Supports 8-bit non-interlaced PNGs: grey, grey+alpha, RGB and RGBA, which is
// what After Effects' saveFrameToPng writes. Everything else throws, so a
// caller never gets a silently wrong diff.
import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG file')
  let offset = 8
  let header = null
  const idat = []
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        interlace: data[12],
      }
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  if (!header) throw new Error('PNG has no IHDR')
  if (header.bitDepth !== 8) throw new Error(`unsupported PNG bit depth: ${header.bitDepth}`)
  if (header.interlace !== 0) throw new Error('interlaced PNGs are not supported')
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[header.colorType]
  if (!channels) throw new Error(`unsupported PNG colour type: ${header.colorType}`)

  const raw = inflateSync(Buffer.concat(idat))
  const width = header.width
  const height = header.height
  const stride = width * channels
  if (raw.length < height * (stride + 1)) throw new Error('PNG pixel data is truncated')

  const pixels = Buffer.alloc(width * height * 4)
  const previous = Buffer.alloc(stride)
  let current = Buffer.alloc(stride)
  let position = 0
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position]
    position += 1
    raw.copy(current, 0, position, position + stride)
    position += stride
    unfilter(filter, current, previous, channels)
    for (let x = 0; x < width; x += 1) {
      const source = x * channels
      const target = (y * width + x) * 4
      if (channels === 1) {
        pixels[target] = current[source]
        pixels[target + 1] = current[source]
        pixels[target + 2] = current[source]
        pixels[target + 3] = 255
      } else if (channels === 2) {
        pixels[target] = current[source]
        pixels[target + 1] = current[source]
        pixels[target + 2] = current[source]
        pixels[target + 3] = current[source + 1]
      } else if (channels === 3) {
        pixels[target] = current[source]
        pixels[target + 1] = current[source + 1]
        pixels[target + 2] = current[source + 2]
        pixels[target + 3] = 255
      } else {
        pixels[target] = current[source]
        pixels[target + 1] = current[source + 1]
        pixels[target + 2] = current[source + 2]
        pixels[target + 3] = current[source + 3]
      }
    }
    current.copy(previous)
    current = Buffer.from(current)
  }
  return { width, height, pixels }
}

function unfilter(filter, line, previous, bpp) {
  const length = line.length
  if (filter === 0) return
  for (let i = 0; i < length; i += 1) {
    const left = i >= bpp ? line[i - bpp] : 0
    const up = previous[i]
    const upLeft = i >= bpp ? previous[i - bpp] : 0
    if (filter === 1) line[i] = (line[i] + left) & 0xff
    else if (filter === 2) line[i] = (line[i] + up) & 0xff
    else if (filter === 3) line[i] = (line[i] + ((left + up) >> 1)) & 0xff
    else if (filter === 4) line[i] = (line[i] + paeth(left, up, upLeft)) & 0xff
    else throw new Error(`unknown PNG filter: ${filter}`)
  }
}

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let c = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

export function encodePng(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Pixel diff: returns stats plus an RGBA image highlighting changed pixels. */
export function diffPixels(a, b, { threshold = 8 } = {}) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`)
  }
  const { width, height } = a
  const total = width * height
  const out = Buffer.alloc(total * 4)
  let changed = 0
  let sum = 0
  let max = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let i = 0; i < total; i += 1) {
    const o = i * 4
    const dr = Math.abs(a.pixels[o] - b.pixels[o])
    const dg = Math.abs(a.pixels[o + 1] - b.pixels[o + 1])
    const db = Math.abs(a.pixels[o + 2] - b.pixels[o + 2])
    const delta = Math.max(dr, dg, db)
    sum += delta
    if (delta > max) max = delta
    if (delta > threshold) {
      changed += 1
      const x = i % width
      const y = Math.floor(i / width)
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      const heat = Math.min(255, 60 + delta * 3)
      out[o] = heat
      out[o + 1] = Math.floor(heat / 4)
      out[o + 2] = Math.floor(heat / 6)
      out[o + 3] = 255
    } else {
      const shade = Math.min(40, 8 + delta)
      out[o] = shade
      out[o + 1] = shade
      out[o + 2] = shade
      out[o + 3] = 255
    }
  }
  return {
    width,
    height,
    totalPixels: total,
    changedPixels: changed,
    changedPercent: Number(((changed / total) * 100).toFixed(3)),
    meanDelta: Number((sum / total).toFixed(3)),
    maxDelta: max,
    bbox: maxX >= 0 ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
    image: out,
  }
}
