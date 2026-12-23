// Built-in demo score: the song map from the film plan and ~60 sound events
// placed the way the v2 storyboard would produce them (bar n starts at 2(n-1) s).
// It contains the eleven example events from film-plan.md unchanged.
const song = [
  { bar: 1, section: 'intro' }, { bar: 5, section: 'build' }, { bar: 6, section: 'drop' },
  { bar: 7, section: 'hero' }, { bar: 9, section: 'groove' }, { bar: 19, section: 'groove2' },
  { bar: 25, section: 'breakdown' }, { bar: 29, section: 'build2' }, { bar: 31, section: 'peak' },
  { bar: 35, section: 'stop' }, { bar: 36, section: 'outro' },
]

const sfx = [
  // Cold open: first line slides in, the slot machine ticks and lands, the question.
  { t: 0.42, type: 'swipe', dur: 0.35, gain: 0.55, pan: -0.2 },
  ...[3.0, 3.14, 3.3, 3.5, 3.75, 4.05, 4.45, 4.95].map((t, i) => ({ t, type: 'tick', gain: 0.75 - i * 0.03, pan: 0.05 })),
  { t: 5.6, type: 'pop', gain: 0.8, pan: 0.05 },
  { t: 6.05, type: 'swipe', dur: 0.3, gain: 0.5, pan: 0.25 },
  // Build and drop: riser and reverse cymbal into the logo hit, sheen on the mark.
  { t: 8.0, type: 'riser', dur: 2.0 },
  { t: 9.6, type: 'reverse', dur: 0.4 },
  { t: 10.0, type: 'impact', gain: 1 },
  { t: 10.55, type: 'shimmer', gain: 0.7, pan: 0.1 },
  // Hero: the three windows rise, a pointer clicks the centre one.
  { t: 12.0, type: 'whoosh', dur: 0.9, gain: 0.7, pan: 0, dir: 1 },
  { t: 12.345, type: 'click', gain: 1, pan: 0.1 },
  { t: 13.0, type: 'whoosh', dur: 0.6, gain: 0.8, pan: -0.5, dir: 1 },
  { t: 14.2, type: 'key', gain: 0.6 },
  // Zoom-through into Overview.
  { t: 17.1, type: 'whoosh', dur: 1.0, gain: 0.9, pan: 0, dir: -1 },
  // 01 Copy.
  { t: 19.75, type: 'whoosh', dur: 0.5, gain: 0.8, pan: 0, dir: 1 },
  { t: 20.5, type: 'tick' },
  { t: 21.1, type: 'click', gain: 0.9, pan: 0.2 },
  { t: 21.42, type: 'pop', gain: 0.7, pan: 0.25 },
  // 02 Drop: a file is dragged in and dropped.
  { t: 25.75, type: 'whoosh', dur: 0.5, gain: 0.8, pan: 0, dir: -1 },
  { t: 26.1, type: 'thud' },
  // 03 Score: type a time, set the score, new best.
  { t: 29.75, type: 'whoosh', dur: 0.5, gain: 0.8, pan: 0, dir: 1 },
  { t: 30.6, type: 'click', gain: 0.9, pan: -0.15 },
  ...[30.95, 31.07, 31.2, 31.36].map((t, i) => ({ t, type: 'key', gain: [0.7, 0.6, 0.75, 0.65][i], pan: -0.1 })),
  { t: 31.0, type: 'shimmer' },
  { t: 33.0, type: 'pop' },
  { t: 34.2, type: 'click', gain: 0.9, pan: 0.2 },
  // 04 Run: start the stopwatch, type a note, stop.
  { t: 35.75, type: 'whoosh', dur: 0.5, gain: 0.8, pan: 0, dir: -1 },
  { t: 36.6, type: 'click', gain: 0.9, pan: 0.35 },
  { t: 38.6, type: 'tick', gain: 0.8, pan: 0.35 },
  ...[38.95, 39.06, 39.15, 39.29, 39.41].map((t, i) => ({ t, type: 'key', gain: 0.5 + (i % 3) * 0.1, pan: -0.2 })),
  { t: 40.0, type: 'swipe', dur: 0.3, pan: 0.4 },
  { t: 41.3, type: 'click', gain: 0.9, pan: 0.35 },
  // 05 Compare.
  { t: 41.75, type: 'whoosh', dur: 0.5, gain: 0.8, pan: 0, dir: 1 },
  { t: 43.0, type: 'click', gain: 0.85, pan: -0.25 },
  { t: 43.35, type: 'swipe', dur: 0.28, gain: 0.6, pan: -0.1 },
  // Breakdown: models and leaderboard rows arrive, a new number one.
  { t: 47.7, type: 'whoosh', dur: 0.8, gain: 0.6, pan: 0, dir: -1 },
  { t: 49.6, type: 'pop', gain: 0.55, pan: -0.3 },
  { t: 50.1, type: 'pop', gain: 0.55, pan: 0 },
  { t: 50.6, type: 'pop', gain: 0.55, pan: 0.3 },
  { t: 53.0, type: 'shimmer', gain: 0.8, pan: 0 },
  // Build 2: montage, riser and reverse into the peak.
  { t: 56.0, type: 'riser', dur: 4.0, gain: 0.9 },
  { t: 57.0, type: 'swipe', dur: 0.25, gain: 0.4, pan: -0.4 },
  { t: 59.0, type: 'swipe', dur: 0.25, gain: 0.45, pan: -0.2 },
  { t: 59.5, type: 'reverse', dur: 0.5 },
  // Peak: the wall of windows.
  { t: 60.0, type: 'impact', gain: 0.9 },
  { t: 60.3, type: 'whoosh', dur: 1.6, gain: 0.7, pan: 0, dir: 1 },
  { t: 63.2, type: 'whoosh', dur: 1.3, gain: 0.6, pan: 0, dir: -1 },
  { t: 65.0, type: 'shimmer', gain: 0.6, pan: 0.3 },
  // Final hit and end card: logo, line, the `npm start` chip.
  { t: 70.0, type: 'impact', gain: 1 },
  { t: 70.45, type: 'shimmer', gain: 0.75, pan: 0 },
  { t: 72.2, type: 'pop', gain: 0.65, pan: 0 },
]

export const demoScore = { bpm: 120, duration: 78.0, song, sfx: sfx.sort((a, b) => a.t - b.t) }
