// Seeded randomness shared by the arranger (Node) and the synth (browser).
// Every consumer takes its own named stream, so adding an sfx event never
// changes the hi-hat humanisation and vice versa.

export function hashSeed(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// mulberry32: small, fast, good enough for audio jitter and noise.
export function rng(seed) {
  let a = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  next.range = (lo, hi) => lo + (hi - lo) * next()
  next.bi = (amount = 1) => (next() * 2 - 1) * amount // -amount..amount
  next.pick = list => list[Math.floor(next() * list.length)]
  next.chance = p => next() < p
  return next
}
