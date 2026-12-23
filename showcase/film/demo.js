// Kit demo: a short film that exercises every kit feature with the existing
// shots. Select it with ?timeline=demo or `render.mjs --timeline demo`.
export const bpm = 120

export default function demo(k) {
  const { E, B, aim, beats, sweep } = k
  const MODELS = ['GPT-6.3 Astra', 'Gemini 4 Neon', 'Claude Opus 5.5', 'Kimi K3.1 Pro', 'GPT-6.2 Sol', 'GLM-5.3', 'Gemini Helium', 'Claude Fable 5.2']

  /* ---------- Hero: three windows rise as a fan (bars 7-8) ---------- */
  const FLOOR = 884
  const fan = (id, shot, side, t0, start) => {
    const x = 960 + side * 640
    const ry = side * -34
    const z = side ? -760 : 0
    const w = side ? 960 : 1010
    const y = FLOOR - (900 * (w / 1440)) / 2
    return {
      type: 'window',
      id,
      shot,
      time: { start },
      cursor: side === 0,
      halo: 0,
      cam: [
        [t0, { x, y: y + 420, z: z - 200, w, ry: ry * 1.6, rx: 8, o: 0, reflect: 0, blur: side ? 10 : 0 }],
        [t0 + 0.25, { o: 1 }, E.linear],
        [t0 + 1.5, { y, z, ry, rx: 0 }, E.expo],
        [t0 + 1.6, { reflect: 0.32 }, E.inout],
        [t0 + 1.2, { blur: side ? 4.5 : 0 }, E.inout],
        ...(side === 0 ? sweep(B(7) + 1.6, 1.3) : []),
      ],
    }
  }

  /* ---------- Wall of windows (bars 16-17) ---------- */
  const wallShots = [
    ['overview', 5.2], ['prompts', 1.6], ['add', 5.0], ['compare', 1.0],
    ['models', 1.2], ['leaderboard', 1.2], ['results', 0.6], ['palette', 1.6],
    ['compare', 6.2], ['add', 10.4], ['leaderboard', 3.6], ['overview', 1.0],
    ['palette', 2.4], ['models', 4.0], ['prompts', 3.6], ['results', 1.8],
  ]
  const wall = wallShots.map(([shot, start], i) => {
    const col = i % 4
    const row = Math.floor(i / 4)
    const x = 960 + (col - 1.5) * 640
    const y = 540 + (row - 1.5) * 420
    return {
      type: 'window',
      id: 'wall' + i,
      shot,
      time: { start },
      cursor: false,
      sfx: false,
      halo: 0,
      cam: [
        [B(16) + 0.05 * i, { x, y, z: -60 * ((i * 7) % 5), o: 0, s: 0.36, shadow: 0.7, radius: 14 }],
        [B(16) + 0.05 * i + 0.5, { o: 1, s: 0.4 }, E.expo],
        ...sweep(B(16) + 0.9 + 0.06 * (col + row), 1.0),
      ],
    }
  })

  const scenes = [
    { id: 'open', from: 0, to: B(6) },
    { id: 'logo', from: B(6), to: B(7) },
    {
      id: 'hero',
      from: B(7),
      to: B(9),
      floor: FLOOR,
      pivot: [960, 560, -240],
      camera: [
        [B(7), { ry: -8, z: -80 }],
        [B(9), { ry: 7, z: 60 }, E.linear],
      ],
      items: [fan('heroL', 'prompts', -1, B(7) + 0.15, 1.2), fan('heroR', 'compare', 1, B(7) + 0.15, 0.5), fan('heroC', 'overview', 0, B(7), 1.0)],
    },
    {
      id: 'overview',
      from: B(9),
      to: B(11),
      items: [
        {
          type: 'window',
          id: 'ovFull',
          shot: 'overview',
          // Same shot clock as the centre hero window, so the zoom-through is seamless.
          time: { start: 1.0 + (B(9) - B(7)) },
          cam: [
            [B(9), { x: 1000, y: 560, w: 1560 }],
            [B(11), { x: 990, y: 552, w: 1640 }, E.linear],
          ],
        },
        { type: 'feature', from: B(9) + 0.5, to: B(11) - 0.1, num: '01', label: 'Overview', title: 'Every model, every prompt.', sub: 'One heatmap for all of your runs.', x: 120, y: 820, size: 58, scrim: true },
      ],
    },
    {
      id: 'add',
      from: B(11),
      to: B(14),
      items: [
        {
          type: 'window',
          id: 'add',
          shot: 'add',
          time: { start: 5.0 },
          chip: { note: '5.7 KB' },
          // A synthetic macro take of the time field and score (dpr 6).
          overlays: ['test-macro'],
          cam: [
            [B(11), { x: 960, y: 560, w: 1540 }],
            [B(11) + 0.6, { x: 960, y: 560, w: 1540 }],
            [B(11) + 1.6, aim(640, 486, 930, 600, 2.9), E.inout],
            [B(12) + 1.0, aim(646, 488, 940, 596, 3.0), E.linear],
            [B(12) + 1.8, { x: 960, y: 560, w: 1540, rx: 0, ry: 0 }, E.inout],
            [B(14), { x: 960, y: 552, w: 1600 }, E.linear],
          ],
        },
        { type: 'callout', id: 'time', from: B(11) + 1.7, to: B(12) + 1.0, win: 'add', at: [676, 471], label: 'Time taken, filled in', sub: 'from the prompt’s stopwatch', offset: [250, 0], sfx: 'pop' },
        { type: 'callout', id: 'score', from: B(11) + 2.3, to: B(12) + 1.0, win: 'add', at: [636, 523], label: 'Score in one drag', offset: [360, 190], sfx: 'pop' },
        { type: 'caption', from: B(13) + 0.4, to: B(14) - 0.05, pos: 'top', y: 96, eyebrow: ['02', 'Score'], lines: [['Drop it in. Score it. Done.']] },
      ],
    },
    {
      id: 'compare',
      from: B(14),
      to: B(15),
      items: [
        {
          type: 'window',
          id: 'compare',
          shot: 'compare',
          time: { start: 0.4 },
          cam: [
            [B(14), { x: 960, y: 560, w: 1520 }],
            [B(15), { x: 960, y: 548, w: 1600 }, E.linear],
          ],
        },
      ],
    },
    {
      id: 'board',
      from: B(15),
      to: B(16),
      items: [
        {
          type: 'window',
          id: 'board',
          shot: 'leaderboard',
          // Plays, then holds on the hovered leader while the callout is up.
          time: [[B(15) - 0.3, 1.6], [B(15) + 1.1, 3.0, 'out'], [B(16), 3.0]],
          cam: [
            [B(15) - 0.3, { x: 1000, y: 580, w: 1480 }],
            [B(16), { x: 960, y: 560, w: 1560 }, E.linear],
          ],
        },
        { type: 'callout', from: B(15) + 0.5, to: B(16) - 0.05, win: 'board', at: [1114, 206], label: 'The frontier, live', sub: 'Artificial Analysis + Arena', offset: [-380, 170] },
      ],
    },
    {
      id: 'wall',
      from: B(16),
      to: B(18),
      zsort: true,
      pivot: [960, 540, 0],
      camera: [
        [B(16), { z: -700, rx: 26, ry: 22, rz: -4, y: 40 }],
        [B(18), { z: 760, rx: 12, ry: -10, rz: 2, y: -10 }, E.inout],
      ],
      items: [...wall, { type: 'statement', from: B(16) + 0.9, to: B(18) - 0.1, lines: ['Every model.', 'Every prompt.', 'One bench.'], soft: [0, 1], size: 104, y: 540, scrim: 0.82 }],
    },
    {
      id: 'end',
      from: B(18),
      to: 38,
      items: [{ type: 'logo', from: B(18) + 0.4, to: 37.2, out: 0.9, tag: 'Your models. Your prompts. Your verdict.', foot: { at: B(18) + 1.9 } }],
    },
  ]

  return {
    duration: 38,
    song: [
      { bar: 1, section: 'intro' },
      { bar: 5, section: 'build' },
      { bar: 6, section: 'drop' },
      { bar: 7, section: 'hero' },
      { bar: 9, section: 'groove' },
      { bar: 16, section: 'peak' },
      { bar: 18, section: 'outro' },
    ],
    background: {
      terrain: [
        [0, { a: 0, lift: 0.03, halo: { y: 470, rx: 860, ry: 190, a: 0.7 } }],
        [3, { a: 0.85 }, E.smooth],
        [B(5), { a: 0.7, lift: 0.0 }],
        [B(6), { a: 1, lift: -0.05 }, E.in],
        [B(7), { a: 0.55, lift: 0.08 }, E.inout],
        [B(9), { a: 0.25 }],
        [B(9) + 1, { a: 0.12 }],
        [B(16), { a: 0.12 }],
        [B(16) + 0.4, { a: 0.4 }],
        [B(18), { a: 0.3 }],
        [B(18) + 1.2, { a: 0.95, lift: 0.02 }, E.smooth],
      ],
      glow: [
        [0, 0.3],
        [B(6), 1],
        [B(9), 0.8],
      ],
      vignette: [
        [0, 0.6],
        [B(7), 0.45],
        [B(9), 0.35],
      ],
      parallax: 0.14,
    },
    pulse: [{ t: B(6), amp: 1, decay: 2.2 }, { t: B(16), amp: 0.9, decay: 3 }, ...beats(16, 18, { amp: 0.45, decay: 6 }), { t: B(18) + 0.4, amp: 1, decay: 2.2 }],
    scenes,
    items: [
      { type: 'caption', from: 0.3, to: B(3) - 0.3, pos: 'center', y: 470, lines: [['A new frontier model ships every few weeks.']] },
      { type: 'kicker', from: B(3), to: B(5) - 0.1, text: 'This week’s leader', y: 400 },
      { type: 'slot', from: B(3) + 0.1, to: B(5) - 0.1, start: B(3) + 0.3, land: B(4) + 1.4, items: MODELS, loops: 1, size: 84, y: 520, ticks: true },
      { type: 'odometer', from: B(3) + 0.3, to: B(5) - 0.1, keys: [[B(3) + 0.4, 41.2], [B(3) + 1.6, 52.7], [B(4) + 0.6, 58.1], [B(4) + 1.4, 61.6]], decimals: 1, prefix: 'Intelligence ', size: 40, y: 625, color: '#cfcfcf' },
      { type: 'statement', from: B(5) + 0.05, to: B(6) - 0.05, lines: ['Which one is best', 'at your work?'], soft: [1], size: 112, y: 520, stagger: 0.16, exit: 'fade' },
      { type: 'logo', from: B(6), to: B(7) + 0.2, out: 0.6, tag: 'Your own benchmark for AI models.' },
      { type: 'caption', from: B(7) + 0.6, to: B(9) - 0.4, pos: 'top', y: 96, lines: [['Every model. Every prompt. One bench.']] },
      { type: 'flash', at: B(6), amp: 0.22, decay: 7 },
      { type: 'black', from: 0, to: 0.4, fadeOut: 0.4 },
      { type: 'black', from: 37.2, to: 99, fadeIn: 0.8 },
    ],
    transitions: [
      { type: 'cut', at: B(6) },
      { type: 'dissolve', at: B(7), dur: 0.5 },
      { type: 'zoom', at: B(9), dur: 1.0, target: { win: 'heroC', at: [720, 450] }, match: true, into: 'ovFull' },
      { type: 'whip', at: B(11), dur: 0.5, dir: 1 },
      { type: 'iris', at: B(14), dur: 0.8, from: { win: 'add', at: [950, 735] } },
      { type: 'dissolve', at: B(15), dur: 0.6 },
      { type: 'cut', at: B(16), kick: 0.04 },
      { type: 'dip', at: B(18), dur: 0.8 },
    ],
    sfx: [
      { t: B(5), type: 'riser', dur: 2.0 },
      { t: B(6) - 0.4, type: 'reverse', dur: 0.4 },
      { t: B(6), type: 'impact', gain: 1 },
      { t: B(7) + 1.6, type: 'shimmer' },
      { t: B(16), type: 'impact', gain: 0.8 },
      { t: B(18) + 0.4, type: 'impact', gain: 0.9 },
    ],
  }
}
