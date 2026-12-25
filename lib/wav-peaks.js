// Minimal WAV reader + onset detector for beat markers.
// Supports 8/16/24/32-bit integer PCM and 32/64-bit float PCM. Anything else
// (compressed WAV, extra codecs) throws so the caller is not misled.
export function detectPeaks(buffer, { threshold = 0.5, minGapSeconds = 0.4, windowSeconds = 0.02 } = {}) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file')
  }
  let offset = 12
  let format = null
  let data = null
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const body = buffer.subarray(offset + 8, offset + 8 + size)
    if (id === 'fmt ') {
      format = {
        audioFormat: body.readUInt16LE(0),
        channels: body.readUInt16LE(2),
        sampleRate: body.readUInt32LE(4),
        bitsPerSample: body.readUInt16LE(14),
      }
    } else if (id === 'data') {
      data = body
    }
    offset += 8 + size + (size % 2)
  }
  if (!format || !data) throw new Error('WAV is missing fmt or data chunk')

  const { audioFormat, channels, sampleRate, bitsPerSample } = format
  const bytesPerSample = bitsPerSample / 8
  const frameSize = bytesPerSample * channels
  const frameCount = Math.floor(data.length / frameSize)
  if (frameCount === 0) throw new Error('WAV has no samples')

  const readSample = (viewOffset) => {
    if (audioFormat === 3) {
      if (bitsPerSample === 32) return data.readFloatLE(viewOffset)
      if (bitsPerSample === 64) return data.readDoubleLE(viewOffset)
      throw new Error(`unsupported float WAV: ${bitsPerSample} bit`)
    }
    if (bitsPerSample === 16) return data.readInt16LE(viewOffset) / 32768
    if (bitsPerSample === 8) return (data.readUInt8(viewOffset) - 128) / 128
    if (bitsPerSample === 24) {
      const value = data.readUInt8(viewOffset) | (data.readUInt8(viewOffset + 1) << 8) | (data.readUInt8(viewOffset + 2) << 16)
      return (value & 0x800000 ? value - 0x1000000 : value) / 8388608
    }
    if (bitsPerSample === 32) return data.readInt32LE(viewOffset) / 2147483648
    throw new Error(`unsupported PCM WAV: ${bitsPerSample} bit`)
  }

  const windowFrames = Math.max(1, Math.round(sampleRate * windowSeconds))
  const envelope = []
  for (let start = 0; start < frameCount; start += windowFrames) {
    let peak = 0
    const end = Math.min(frameCount, start + windowFrames)
    for (let frame = start; frame < end; frame += 1) {
      let mixed = 0
      for (let channel = 0; channel < channels; channel += 1) mixed += Math.abs(readSample(frame * frameSize + channel * bytesPerSample))
      peak = Math.max(peak, mixed / channels)
    }
    envelope.push({ t: start / sampleRate, peak })
  }

  const peaks = []
  for (let i = 1; i < envelope.length - 1; i += 1) {
    const current = envelope[i]
    if (current.peak < threshold) continue
    if (current.peak < envelope[i - 1].peak || current.peak < envelope[i + 1].peak) continue
    const previous = peaks.length > 0 ? peaks[peaks.length - 1] : -Infinity
    if (current.t - previous < minGapSeconds) continue
    peaks.push(Number(current.t.toFixed(3)))
  }
  return {
    durationSeconds: Number((frameCount / sampleRate).toFixed(3)),
    sampleRate,
    channels,
    peaks,
  }
}
