// Self-made audio/image fixtures for the live suites (original, MIT).
// Nothing here is sampled or downloaded from a third party: every sample is
// synthesised from sine waves and every PNG is drawn pixel by pixel below.
//
//   node test/fixtures/make-media.mjs [outputDir]
//
// live-tools.mjs calls writeMediaFixtures() at start-up with
// <workspace>/临时/ae-smoke/media so that its "workspace-relative path" steps
// keep exercising relative paths without depending on the author's projects.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { encodePng } from '../../lib/png-diff.js'

function writeWav(file, sampleRate, samples) {
  const data = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    data.writeInt16LE(Math.round(v * 32767), i * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(data.length, 40)
  writeFileSync(file, Buffer.concat([header, data]))
}

function synth(seconds, sampleRate, fn) {
  const n = Math.round(seconds * sampleRate)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 1) out[i] = fn(i / sampleRate, i, n)
  return out
}

export function writeMediaFixtures(dir) {
  mkdirSync(dir, { recursive: true })
  const sr = 44100

  // 10 s ambient bed: two low sines with a slow swell (for ae_sfx / ae_duck /
  // ae_audio_markers).
  const bed = synth(10, sr, (t) => {
    const swell = 0.35 + 0.15 * Math.sin(2 * Math.PI * 0.2 * t)
    return (Math.sin(2 * Math.PI * 55 * t) + 0.5 * Math.sin(2 * Math.PI * 110 * t)) * swell
  })
  writeWav(join(dir, 'bed-10s.wav'), sr, bed)

  // 3 s rising sweep (for ae_sfx and the relative-path audio step).
  const riser = synth(3, sr, (t) => {
    const f = 200 + (600 * t) / 3
    const amp = 0.55 * Math.min(1, t / 0.05) * Math.min(1, (3 - t) / 0.08)
    return Math.sin(2 * Math.PI * f * t) * amp
  })
  writeWav(join(dir, 'riser-3s.wav'), sr, riser)
  writeWav(join(dir, 'riser.wav'), sr, riser)

  // 24 s click track at exactly 120 BPM (one strong hit every 0.5 s) with a
  // quiet pad, for ae_beat_map.
  const music = synth(24, sr, (t) => {
    const beatPhase = t % 0.5
    const hit = Math.exp(-beatPhase * 22) * (0.85 * Math.sin(2 * Math.PI * 170 * beatPhase) + 0.3 * Math.sin(2 * Math.PI * 680 * beatPhase))
    const pad = 0.07 * Math.sin(2 * Math.PI * 110 * t)
    return hit + pad
  })
  writeWav(join(dir, 'cny_music_24s.wav'), sr, music)

  // Two distinct 96x64 PNGs (for the footage replace step).
  const make = (rgbA, rgbB, square) => {
    const w = 96, h = 64, rgba = Buffer.alloc(w * h * 4)
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const inside = square && x >= 32 && x < 64 && y >= 16 && y < 48
      const c = inside ? rgbA : rgbB
      const o = (y * w + x) * 4
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255
    }
    return encodePng(w, h, rgba)
  }
  writeFileSync(join(dir, 'probe-a.png'), make([250, 240, 220], [228, 87, 46], false))
  writeFileSync(join(dir, 'probe-b.png'), make([246, 196, 83], [63, 114, 155], true))

  return dir
}

if (process.argv[1] && process.argv[1].endsWith('make-media.mjs')) {
  const out = process.argv[2] ?? join(fileURLToPath(new URL('.', import.meta.url)), 'media')
  console.log('wrote media fixtures to', writeMediaFixtures(out))
}
