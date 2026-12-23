// Node side mix and master. Inputs are the four rendered buses.
//   bed = drums + bass + music  -> 22 Hz high-pass -> duck 2-3 dB under UI sfx -> glue compressor
//   mix = bed + sfx             -> gain to -14 LUFS -> true-peak limiter (ceiling below -1 dBTP)
// The stems (bed and sfx) are written pre-master, at unity, so
// master = limiter(gain * (stems/music.wav + stems/sfx.wav)).
import { biquad, filter, compress, limit, softClip, loudness, truePeak, db, undb } from './dsp.js'
import { DUCKING_TYPES } from './arrange.js'

export const MIX = {
  drums: 1.0,
  bass: 1.0,
  music: 1.0,
  sfx: 1.0,
  targetLufs: -14,
  ceilingDb: -1.4,
}

const LEN = { click: 0.12, key: 0.1, tick: 0.08, pop: 0.22, thud: 0.28, shimmer: 0.7 }

// Gain curve (linear) that dips the music 2-3 dB under UI sounds, starting a
// little before each event so the dip is in place when the transient lands.
export function sfxDuck(plan, n, rate) {
  const target = new Float32Array(n) // dB of reduction wanted
  for (const e of plan.sfx) {
    if (!DUCKING_TYPES.has(e.type)) continue
    const depth = 2 + Math.min(1, e.gain)
    const len = e.dur || LEN[e.type] || 0.15
    const s0 = Math.max(0, Math.round((e.t - 0.03) * rate))
    const s1 = Math.min(n, Math.round((e.t + len) * rate))
    for (let i = s0; i < s1; i++) if (depth > target[i]) target[i] = depth
  }
  const aA = Math.exp(-1 / (0.012 * rate))
  const aR = Math.exp(-1 / (0.2 * rate))
  const g = new Float32Array(n)
  let env = 0
  let max = 0
  for (let i = 0; i < n; i++) {
    const t = target[i]
    env = t > env ? aA * env + (1 - aA) * t : aR * env + (1 - aR) * t
    if (env > max) max = env
    g[i] = undb(-env)
  }
  return { g, max }
}

export function mixAndMaster(stems, plan, mix = MIX) {
  const { rate } = plan
  const n = stems.drums[0].length
  const hp = biquad('highpass', 22, rate, 0.7071)
  const bed = [0, 1].map(c => {
    const o = new Float32Array(n)
    const d = stems.drums[c], b = stems.bass[c], m = stems.music[c]
    for (let i = 0; i < n; i++) o[i] = d[i] * mix.drums + b[i] * mix.bass + m[i] * mix.music
    return filter(o, hp)
  })
  const sfx = [0, 1].map(c => filter(stems.sfx[c].map(v => v * mix.sfx), hp))

  const duck = sfxDuck(plan, n, rate)
  for (const c of bed) for (let i = 0; i < n; i++) c[i] *= duck.g[i]
  // Glue: 2:1 from just above the bed's own loudness, slow attack so kicks keep their punch.
  const bedLufs = loudness(bed, rate).integrated
  const glue = compress(bed, rate, { threshold: bedLufs + (mix.glueOffset ?? 0), ratio: 2, knee: 8, attack: 0.025, release: 0.18 })
  // Bed tone: a little less sub, less box at 500 Hz, more presence and air.
  const eq = [biquad('lowshelf', 70, rate, 0.7, -1.5), biquad('peaking', 500, rate, 0.9, -1.5), biquad('peaking', 3200, rate, 0.8, 1.5), biquad('highshelf', 9000, rate, 0.7, 2)]
  const music = glue.out.map(c => eq.reduce((x, k) => filter(x, k), c))

  // Master: sum, then find the gain that lands -14 LUFS after limiting.
  const sum = [0, 1].map(c => music[c].map((v, i) => v + sfx[c][i]))
  fadeEnds(sum, rate, plan.duration)
  const ceiling = undb(mix.ceilingDb)
  let gainDb = mix.targetLufs - loudness(sum, rate).integrated
  let res = null
  let clip = null
  let lufs = 0
  for (let pass = 0; pass < 4; pass++) {
    const g = undb(gainDb)
    // A soft clipper takes the first dB or two off rare coincident peaks, the limiter the rest.
    clip = softClip(sum.map(c => c.map(v => v * g)), { knee: undb(mix.ceilingDb - 2), ceiling: undb(mix.ceilingDb + 1) })
    res = limit(clip.out, rate, { ceiling })
    lufs = loudness(res.out, rate).integrated
    if (Math.abs(lufs - mix.targetLufs) < 0.05) break
    gainDb += mix.targetLufs - lufs
  }
  // Safety: interpolation error can leave a hair over the ceiling.
  let tp = truePeak(res.out)
  if (tp > ceiling) {
    const k = ceiling / tp
    for (const c of res.out) for (let i = 0; i < n; i++) c[i] *= k
    tp = truePeak(res.out)
  }
  return {
    master: res.out,
    stems: { music, sfx },
    report: {
      gainDb,
      lufs,
      truePeakDb: db(tp),
      limiter: { maxGr: res.maxGr, meanGr: res.meanGr, activeSeconds: res.activeSeconds },
      clipper: { maxCut: clip.maxCut, ms: clip.clippedMs },
      glue: { maxGr: glue.maxGr, meanGr: glue.meanGr, threshold: bedLufs + (mix.glueOffset ?? 0) },
      duckMaxDb: duck.max,
    },
  }
}

// 5 ms fade-in and a 1.2 s fade-out to digital silence at the very end.
function fadeEnds(chs, rate, duration) {
  const n = chs[0].length
  const fi = Math.round(0.005 * rate)
  const fo = Math.round(1.2 * rate)
  for (const c of chs) {
    for (let i = 0; i < fi; i++) c[i] *= i / fi
    for (let i = 0; i < fo; i++) c[n - 1 - i] *= (1 - Math.cos((Math.PI * i) / fo)) / 2
  }
}
