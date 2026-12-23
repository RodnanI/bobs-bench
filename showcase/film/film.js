// Bob's Bench launch film, v2. 120 BPM: one bar = 2 s, bar n starts at
// 2 (n - 1) s. Timings come from the recorder's marks (shot seconds), with the
// spec's values as fallbacks, so the edit follows the real takes.
// Shot list: showcase/checks/shots-v2.md. Kit API: header of kit.js.
export const bpm = 120

export default function launch(k) {
  const { E, B, aim, beats, sweep, clamp } = k
  const mk = (shot, label, def) => {
    const v = k.shot(shot)?.marks?.[label]
    return v == null ? def : v
  }
  const len = (shot, def) => k.shot(shot)?.duration ?? def

  /* ---------- Framings ---------- */
  // LOW: window below a top caption. MID: whole window with room above.
  // FULL: the window fills the frame. RIGHT: tilted, leaving the left third
  // for a caption.
  const LOW = { x: 960, y: 806, w: 1500, rx: 0, ry: 0, rz: 0, o: 1 }
  const MID = { x: 960, y: 612, w: 1320, rx: 0, ry: 0, rz: 0, o: 1 }
  const FULL = { x: 960, y: 552, w: 1640, rx: 0, ry: 0, rz: 0, o: 1 }
  const RIGHT = { x: 1262, y: 566, w: 1290, rx: 3, ry: -16, rz: 0, o: 1 }
  const lift = (f, dy = -8, dw = 40) => ({ ...f, y: f.y + dy, w: f.w + dw })
  // The add dialog framed on the right, clear of a left caption.
  const DIALOG = aim(720, 450, 1210, 560, 1.22)

  /* ---------- App points (1440 x 900 app px), measured on the takes ---------- */
  const P = {
    heatEmpty: [494, 312], // Claude Opus 5.5 x Balls in a spinning heptagon (not tested)
    heatCentre: [832, 318],
    pill: [1065, 31], // the stopwatch pill, left of Copy prompt
    barRight: [1130, 32], // centre of the pill + Copy prompt
    timeField: [640, 462], // Add result: Time taken + Cost row
    timeValue: [482, 459], // the captured time itself
    picker: [772, 520], // the model picker list while searching
    scoreRow: [720, 533], // the score marks
    astraTen: [494, 199], // heatfill: GPT-6.3 Astra x heptagon (10)
    leader: [1122, 208], // leaderboard: the frontier's leader
  }

  /* ---------- Marks (shot seconds) ---------- */
  const ov = { empty: mk('overview', 'emptyHover', 3.7) }
  const pr = { rail: mk('prompts', 'rail', 0.6), copy: mk('prompts', 'copy', 3.0) }
  const ad = {
    drop: mk('add', 'drop', 1.4),
    dialog: mk('add', 'dialog', 2.0),
    search: mk('add', 'search', 3.4),
    picked: mk('add', 'picked', 4.4),
    scored: mk('add', 'scored', 7.0),
    saved: mk('add', 'saved', 8.4),
    arrived: mk('add', 'arrived', 10.2),
  }
  const vw = { open: mk('viewer', 'open', 0.5), phone: mk('viewer', 'phone', 2.1) }
  const cp = { split: mk('compare', 'split', 2.4), drag: mk('compare', 'drag', 3.2), focus: mk('compare', 'focus', 7.0) }
  const lb = { leader: mk('leaderboard', 'leader', 1.8), value: mk('leaderboard', 'value', 3.4) }
  const pa = { open: mk('palette', 'open', 0.3), typed: mk('palette', 'typed', 1.8) }

  /* ---------- Bars ---------- */
  const T = {
    logo: B(6), // 10
    hero: B(8), // 14
    overview: B(10), // 18
    copy: B(12), // 22
    add: B(15), // 28
    run: B(22), // 42
    fill: B(25), // 48
    compare: B(26), // 50
    models: B(30), // 58
    board: B(32), // 62
    montage: B(34), // 66
    wall: B(36), // 70
    stop: B(39), // 76
    end: B(40), // 78
  }
  const DURATION = B(44) // 86

  /* ---------- Hero: three windows rise as a fan ---------- */
  const FLOOR = 900
  const fan = (id, shot, side, t0, time) => {
    const x = 960 + side * 650
    const ry = side * -32
    const z = side ? -720 : 0
    const w = side ? 940 : 1040
    const y = FLOOR - (900 * (w / 1440)) / 2
    return {
      type: 'window',
      id,
      shot,
      time,
      cursor: false,
      sfx: false,
      halo: 0,
      cam: [
        [t0, { x, y: y + 440, z: z - 220, w, ry: ry * 1.6, rx: 9, o: 0, reflect: 0, blur: side ? 10 : 0 }],
        [t0 + 0.25, { o: 1 }, E.linear],
        [t0 + 1.55, { y, z, ry, rx: 0 }, E.expo],
        [t0 + 1.7, { reflect: 0.3 }, E.inout],
        [t0 + 1.3, { blur: side ? 4.5 : 0 }, E.inout],
        ...(side === 0 ? sweep(t0 + 1.7, 1.3) : []),
      ],
    }
  }
  // The overview plays its entrance at full speed, then nearly holds while the
  // fan settles, then runs at 1x from the zoom-through.
  const ovTime = [
    [T.hero, 0, 'linear'],
    [T.hero + 1.2, 1.2, 'linear'],
    [T.overview, 1.6, 'linear'],
    [T.copy + 0.5, 1.6 + (T.copy + 0.5 - T.overview), 'linear'],
  ]
  const tOv = s => T.overview + (s - 1.6)

  /* ---------- Add result: play, hold on the captured time, play to the end ---------- */
  // The viewer take continues the add take, so the add take must reach its
  // last frame exactly at the cut. The part after the hold is retimed to land
  // there (kept within 0.85x-1.15x; past that it holds its last frame).
  const addStart = Math.max(0, ad.drop - 1.15)
  const holdAt = ad.dialog + 0.45 // the stopwatch digits have landed
  const holdFor = 1.5
  const addEnd = len('add', 12.2) - 1 / 60
  const resume = T.add + (holdAt - addStart) + holdFor
  const rate = clamp((addEnd - holdAt - 0.04) / (T.run - resume), 0.85, 1.15)
  const tAdd = s => (s <= holdAt ? T.add + (s - addStart) : resume + (s - holdAt - 0.04) / rate)
  const addTime = [
    [T.add, addStart, 'linear'],
    [resume - holdFor, holdAt, 'linear'],
    [resume, holdAt + 0.04, 'linear'],
    [T.run, holdAt + 0.04 + (T.run - resume) * rate, 'linear'],
  ]
  const at = {
    drop: tAdd(ad.drop),
    dialog: tAdd(ad.dialog),
    hold: resume - holdFor,
    search: tAdd(ad.search),
    picked: tAdd(ad.picked),
    scored: tAdd(ad.scored),
    saved: tAdd(ad.saved),
    arrived: tAdd(ad.arrived),
  }

  /* ---------- Other shot clocks (shot second -> film second) ---------- */
  const prStart = 0
  const tPr = s => T.copy + (s - prStart)
  const vwStart = 0.5
  const tVw = s => T.run + s - vwStart
  const cpStart = Math.max(0, cp.split - 1.0)
  const tCp = s => T.compare + (s - cpStart)
  const lbStart = Math.max(0, lb.leader - 1.4)
  const tLb = s => T.board + (s - lbStart)
  const paStart = Math.max(0, pa.open - 0.25)
  const quickAt = T.montage + 2.5

  /* ---------- The wall of windows ---------- */
  const wallShots = [
    ['overview', 6.0], ['results', 1.2], ['add', ad.search + 0.4], ['compare', cp.drag + 1.6],
    ['viewer', vw.phone + 1.2], ['models', 3.6], ['leaderboard', lb.value + 0.8], ['prompts', pr.copy + 1.6],
    ['compare', 1.2], ['add', ad.scored + 0.3], ['heatfill', 2.4], ['palette', pa.typed + 0.4],
    ['terrain', 1.4], ['phones', 1.2], ['viewer', vw.open + 1.4], ['list', 1.2],
  ]
  const wall = wallShots.map(([shot, start], i) => {
    const col = i % 4
    const row = Math.floor(i / 4)
    return {
      type: 'window',
      id: 'wall' + i,
      shot,
      time: { start },
      cursor: false,
      sfx: false,
      halo: 0,
      cam: [
        [T.wall + 0.045 * i, { x: 960 + (col - 1.5) * 650, y: 540 + (row - 1.5) * 425, z: -70 * ((i * 7) % 5), o: 0, s: 0.36, shadow: 0.7, radius: 14 }],
        [T.wall + 0.045 * i + 0.55, { o: 1, s: 0.4 }, E.expo],
        ...sweep(T.wall + 1.0 + 0.07 * (col + row), 1.0),
      ],
    }
  })

  /* ---------- Montage cuts, one beat each ---------- */
  const quick = (id, shot, t0, start, frame = FULL) => ({
    id,
    from: t0,
    to: t0 + 0.5,
    items: [
      {
        type: 'window',
        id,
        shot,
        time: { start },
        cursor: false,
        cam: [
          [t0, { ...frame, w: frame.w * 1.02 }],
          [t0 + 0.5, { ...frame, w: frame.w * 1.07 }, E.linear],
        ],
      },
    ],
  })

  const scenes = [
    { id: 'open', from: 0, to: T.logo },
    { id: 'logo', from: T.logo, to: T.hero },
    {
      id: 'hero',
      from: T.hero,
      to: T.overview,
      floor: FLOOR,
      pivot: [960, 560, -240],
      camera: [
        [T.hero, { ry: -8, z: -80 }],
        [T.overview, { ry: 7, z: 70 }, E.linear],
      ],
      items: [
        fan('heroL', 'results', -1, T.hero + 0.15, { start: 1.0, rate: 0.35 }),
        fan('heroR', 'compare', 1, T.hero + 0.15, { start: 0.6, rate: 0.35 }),
        fan('heroC', 'overview', 0, T.hero, ovTime),
      ],
    },
    {
      id: 'overview',
      from: T.overview,
      to: T.copy,
      items: [
        {
          type: 'window',
          id: 'ovFull',
          shot: 'overview',
          time: ovTime,
          cam: [
            [T.overview, LOW],
            [T.overview + 0.9, aim(...P.heatCentre, 960, 640, 1.22), E.inout],
            [T.copy, aim(...P.heatCentre, 960, 632, 1.28), E.linear],
          ],
        },
        { type: 'caption', from: T.overview + 0.35, to: T.copy - 0.1, pos: 'top', y: 92, lines: [['Every model on every prompt, at a glance.']] },
      ],
    },
    {
      id: 'copy',
      from: T.copy,
      to: T.add,
      items: [
        {
          type: 'window',
          id: 'copy',
          shot: 'prompts',
          time: { start: prStart },
          overlays: ['prompts~bar'],
          // A new framing on the cut: the take continues the overview's
          // last frame, not the frame the overview scene ends on.
          cam: [
            [T.copy, LOW],
            [tPr(pr.copy) + 0.1, lift(LOW, -6, 30), E.linear],
            [tPr(pr.copy) + 0.95, aim(...P.barRight, 1060, 470, 3.1), E.inout],
            [T.add, aim(...P.barRight, 1060, 466, 3.3), E.linear],
          ],
        },
        { type: 'caption', from: T.copy + 0.3, to: tPr(pr.copy) + 0.55, pos: 'top', y: 92, eyebrow: ['01', 'Copy'], lines: [['Copy a prompt. The clock starts.']] },
        { type: 'callout', from: tPr(pr.copy) + 1.0, to: T.add - 0.1, win: 'copy', at: P.pill, label: 'The stopwatch starts on copy', sub: 'and stops when the output comes back', offset: [-430, 190], sfx: 'pop' },
      ],
    },
    {
      id: 'add',
      from: T.add,
      to: T.run,
      items: [
        {
          type: 'window',
          id: 'add',
          shot: 'add',
          time: addTime,
          chip: { note: '5.7 KB' },
          overlays: ['add~time', 'add~score'],
          cam: [
            [T.add, LOW],
            [at.dialog - 0.1, LOW],
            [at.hold - 0.1, aim(...P.timeField, 980, 600, 2.7), E.inout],
            [resume, aim(...P.timeField, 980, 596, 2.8), E.linear],
            [resume + 0.8, DIALOG, E.inout],
            [at.search, DIALOG],
            [at.search + 0.6, aim(...P.picker, 1320, 560, 1.6), E.inout],
            [at.picked + 0.25, aim(...P.picker, 1320, 556, 1.64), E.linear],
            [at.picked + 0.9, DIALOG, E.inout],
            [at.scored - 1.3, { ...DIALOG, w: DIALOG.w * 1.02 }, E.linear],
            [at.scored - 0.4, aim(...P.scoreRow, 980, 600, 2.6), E.inout],
            // The score close-up has sharp frames until about scored + 0.95.
            [at.scored + 0.7, aim(...P.scoreRow, 980, 596, 2.7), E.linear],
            [at.saved + 0.4, LOW, E.inout],
            [T.run, lift(LOW, -6, 30), E.linear],
          ],
        },
        { type: 'caption', from: T.add + 0.15, to: at.dialog - 0.1, pos: 'top', y: 92, eyebrow: ['02', 'Drop'], lines: [['Drop in whatever the model made.']] },
        { type: 'callout', from: at.hold + 0.1, to: resume - 0.05, win: 'add', at: P.timeValue, label: 'Time taken, captured', sub: 'from the stopwatch, no typing', offset: [360, -150], sfx: 'pop' },
        { type: 'caption', from: resume + 0.5, to: at.scored - 0.6, pos: 'left', y: 384, eyebrow: ['03', 'Score'], scrim: true, lines: [['Pick the model.'], ['Its benchmarks', 'soft', 0.5], ['come with it.', 'soft', 0.5]] },
        { type: 'callout', from: at.scored + 0.1, to: at.scored + 0.75, win: 'add', at: P.scoreRow, label: 'A new best', sub: 'on your own prompt', offset: [330, -150], sfx: 'shimmer' },
        { type: 'caption', from: at.saved + 0.6, to: T.run - 0.1, pos: 'top', y: 92, eyebrow: ['03', 'Score'], lines: [['Saved, ranked, remembered.']] },
      ],
    },
    {
      id: 'run',
      from: T.run,
      to: T.fill,
      items: [
        {
          type: 'window',
          id: 'run',
          shot: 'viewer',
          time: { start: vwStart },
          cam: [
            [T.run, lift(LOW, -6, 30)],
            [tVw(vw.open) + 0.5, MID, E.inout],
            [T.fill, lift(MID, -6, 36), E.linear],
          ],
        },
        { type: 'caption', from: tVw(vw.open) + 0.3, to: T.fill - 0.1, pos: 'top', y: 84, eyebrow: ['04', 'Run'], lines: [['Every output runs live, at any size.']] },
      ],
    },
    {
      id: 'fill',
      from: T.fill,
      to: T.compare,
      items: [
        {
          type: 'window',
          id: 'fill',
          shot: 'heatfill',
          time: { start: 0.25 },
          cam: [
            [T.fill, aim(...P.heatCentre, 960, 620, 1.2)],
            [T.compare, aim(...P.astraTen, 900, 520, 1.55), E.inout],
          ],
        },
        { type: 'callout', from: T.fill + 0.55, to: T.compare - 0.08, win: 'fill', at: P.astraTen, label: 'GPT-6.3 Astra', sub: '10 on Balls in a spinning heptagon', offset: [330, 150], sfx: 'pop' },
      ],
    },
    {
      id: 'compare',
      from: T.compare,
      to: T.models,
      items: [
        {
          type: 'window',
          id: 'compare',
          shot: 'compare',
          time: { start: cpStart },
          cam: [
            [T.compare, LOW],
            [tCp(cp.split) + 0.2, LOW],
            [tCp(cp.drag) + 0.2, FULL, E.inout],
            [tCp(cp.focus) - 0.2, lift(FULL, -4, 30), E.linear],
            [tCp(cp.focus) + 0.6, LOW, E.inout],
            [T.models, lift(LOW, -6, 30), E.linear],
          ],
        },
        { type: 'caption', from: T.compare + 0.3, to: tCp(cp.drag) - 0.2, pos: 'top', y: 92, eyebrow: ['05', 'Compare'], lines: [['Every model, side by side.']] },
        { type: 'caption', from: tCp(cp.focus) + 0.5, to: T.models - 0.1, pos: 'top', y: 92, eyebrow: ['05', 'Compare'], lines: [['Rate them all in one pass.']] },
      ],
    },
    {
      id: 'models',
      from: T.models,
      to: T.board,
      items: [
        {
          type: 'window',
          id: 'models',
          shot: 'models',
          time: { start: 0.1 },
          cam: [
            [T.models, RIGHT],
            [T.board, { ...RIGHT, x: RIGHT.x - 14, w: RIGHT.w + 40, ry: -12 }, E.linear],
          ],
        },
        { type: 'caption', from: T.models + 0.4, to: T.board - 0.1, pos: 'left', y: 384, eyebrow: ['06', 'Models'], lines: [['Artificial Analysis'], ['and Arena, built in.'], ['Intelligence, cost, speed\nand votes for every model.', 'small', 0.6]] },
      ],
    },
    {
      id: 'board',
      from: T.board,
      to: T.montage,
      items: [
        {
          type: 'window',
          id: 'board',
          shot: 'leaderboard',
          time: { start: lbStart },
          cam: [
            [T.board, LOW],
            [T.montage, lift(LOW, -8, 40), E.linear],
          ],
        },
        { type: 'caption', from: T.board + 0.35, to: T.montage - 0.1, pos: 'top', y: 92, eyebrow: ['07', 'Leaderboard'], lines: [['See where the frontier is.']] },
        { type: 'callout', from: tLb(lb.leader) + 0.1, to: tLb(lb.value) - 0.1, win: 'board', at: P.leader, label: 'Today’s leader', sub: 'from Artificial Analysis', offset: [-360, 130] },
      ],
    },
    {
      id: 'palette',
      from: T.montage,
      to: quickAt,
      items: [
        {
          type: 'window',
          id: 'palette',
          shot: 'palette',
          time: { start: paStart },
          cam: [
            [T.montage, LOW],
            [quickAt, lift(LOW, -10, 60), E.linear],
          ],
        },
        { type: 'caption', from: T.montage + 0.2, to: quickAt - 0.05, pos: 'top', y: 92, lines: [['One keystroke from anything.']] },
      ],
    },
    quick('qTerrain', 'terrain', quickAt, mk('terrain', 'in', 0.9)),
    quick('qPhones', 'phones', quickAt + 0.5, mk('phones', 'in', 0.8)),
    quick('qShortcuts', 'shortcuts', quickAt + 1.0, mk('shortcuts', 'in', 0.8), MID),
    {
      id: 'wall',
      from: T.wall,
      to: T.stop,
      zsort: true,
      pivot: [960, 540, 0],
      camera: [
        [T.wall, { z: -720, rx: 26, ry: 22, rz: -4, y: 40 }],
        [T.stop, { z: 780, rx: 12, ry: -10, rz: 2, y: -10 }, E.inout],
      ],
      items: [...wall, { type: 'statement', from: T.wall + 0.9, to: T.stop - 0.15, lines: ['Every model.', 'Every prompt.', 'One bench.'], soft: [0, 1], size: 108, y: 540, scrim: 0.82 }],
    },
    {
      id: 'stop',
      from: T.stop,
      to: T.end,
      items: [{ type: 'statement', from: T.stop + 0.35, to: T.end - 0.12, lines: ['Stop guessing.'], size: 92, y: 540, stagger: 0.1, exit: 'fade' }],
    },
    {
      id: 'end',
      from: T.end,
      to: DURATION,
      items: [{ type: 'logo', from: T.end, to: DURATION - 0.9, out: 0.9, tag: 'Your models. Your prompts. Your verdict.', foot: { at: T.end + 1.6 } }],
    },
  ]

  /* ---------- Open: the problem, in type ---------- */
  const MODELS = ['GPT-6.3 Astra', 'Gemini 4 Neon', 'Claude Opus 5.5', 'Kimi K3.1 Pro', 'GPT-6.2 Sol', 'GLM-5.3', 'Gemini Helium', 'GPT-6.1 Terra', 'Claude Fable 5.2']
  const items = [
    { type: 'black', from: 0, to: 0.5, fadeOut: 0.5 },
    { type: 'caption', from: 0.35, to: B(3) - 0.3, pos: 'center', y: 470, lines: [['A new frontier model ships every few weeks.']] },
    { type: 'kicker', from: B(3), to: B(5) - 0.1, text: 'This week’s leader', y: 402 },
    { type: 'slot', from: B(3) + 0.1, to: B(5) - 0.1, start: B(3) + 0.3, land: B(4) + 1.4, items: MODELS, loops: 1, size: 86, y: 520, ticks: true },
    { type: 'odometer', from: B(3) + 0.3, to: B(5) - 0.1, keys: [[B(3) + 0.4, 41.2], [B(3) + 1.6, 52.7], [B(4) + 0.6, 58.1], [B(4) + 1.4, 61.6]], decimals: 1, prefix: 'Intelligence ', size: 40, y: 628, color: '#cfcfcf' },
    { type: 'statement', from: B(5) + 0.05, to: T.logo - 0.05, lines: ['Which one is best', 'at your work?'], soft: [1], size: 112, y: 520, stagger: 0.16, exit: 'fade' },
    { type: 'flash', at: T.logo, amp: 0.22, decay: 7 },
    { type: 'logo', from: T.logo, to: T.hero - 0.2, out: 0.6, tag: 'Your own benchmark for AI models.' },
    { type: 'caption', from: T.hero + 0.6, to: T.overview - 0.4, pos: 'top', y: 92, lines: [['Test every model on the work you actually do.']] },
    { type: 'flash', at: T.end, amp: 0.2, decay: 7 },
    { type: 'black', from: DURATION - 0.9, to: 999, fadeIn: 0.9 },
  ]

  return {
    duration: DURATION,
    audioFade: 2.4,
    song: [
      { bar: 1, section: 'intro' },
      { bar: 5, section: 'build' },
      { bar: 6, section: 'drop' },
      { bar: 8, section: 'hero' },
      { bar: 10, section: 'groove' },
      { bar: 22, section: 'groove2' },
      { bar: 30, section: 'breakdown' },
      { bar: 34, section: 'build2' },
      { bar: 36, section: 'peak' },
      { bar: 39, section: 'stop' },
      { bar: 40, section: 'outro' },
    ],
    marks: { add: at, rate, T },
    background: {
      terrain: [
        [0, { a: 0, lift: 0.03, halo: { y: 470, rx: 860, ry: 190, a: 0.7 } }],
        [3, { a: 0.85 }, E.smooth],
        [B(5), { a: 0.7, lift: 0.0 }],
        [T.logo, { a: 1, lift: -0.05, halo: { y: 548, rx: 840, ry: 220, a: 1 } }, E.in],
        [T.hero, { a: 0.55, lift: 0.08 }, E.inout],
        [T.overview, { a: 0.22 }],
        [T.overview + 1, { a: 0.1 }],
        [T.wall, { a: 0.1 }],
        [T.wall + 0.4, { a: 0.4 }],
        [T.stop, { a: 0.1 }],
        [T.end, { a: 0.3, halo: { y: 556, rx: 860, ry: 250, a: 1 } }],
        [T.end + 1.2, { a: 0.95, lift: 0.02 }, E.smooth],
      ],
      glow: [
        [0, 0.3],
        [T.logo, 1],
        [T.overview, 0.8],
        [T.stop, 0.25],
        [T.end, 0.9],
      ],
      vignette: [
        [0, 0.6],
        [T.hero, 0.45],
        [T.overview, 0.35],
      ],
      parallax: 0.14,
    },
    pulse: [{ t: T.logo, amp: 1, decay: 2.2 }, { t: T.wall, amp: 0.9, decay: 3 }, ...beats(36, 39, { amp: 0.45, decay: 6 }), { t: T.end, amp: 1, decay: 2.2 }],
    scenes,
    items,
    transitions: [
      { type: 'cut', at: T.logo },
      { type: 'dissolve', at: T.hero, dur: 0.5 },
      { type: 'zoom', at: T.overview, dur: 1.0, target: { win: 'heroC', at: [720, 450] }, match: true, into: 'ovFull' },
      { type: 'cut', at: T.copy },
      { type: 'dip', at: T.add, dur: 0.5 },
      { type: 'cut', at: T.run },
      { type: 'whip', at: T.fill, dur: 0.5, dir: 1 },
      { type: 'whip', at: T.compare, dur: 0.5, dir: 1 },
      { type: 'iris', at: T.models, dur: 0.8, from: [960, 540] },
      { type: 'whip', at: T.board, dur: 0.5, dir: -1 },
      { type: 'dissolve', at: T.montage, dur: 0.4 },
      { type: 'cut', at: quickAt, kick: 0.04 },
      { type: 'cut', at: quickAt + 0.5, kick: 0.04 },
      { type: 'cut', at: quickAt + 1.0, kick: 0.04 },
      { type: 'cut', at: T.wall, kick: 0.04 },
      { type: 'dip', at: T.stop, dur: 0.3 },
      { type: 'cut', at: T.end },
    ],
    sfx: [
      { t: B(5), type: 'riser', dur: 2.0 },
      { t: T.logo - 0.4, type: 'reverse', dur: 0.4 },
      { t: T.logo, type: 'impact', gain: 1 },
      { t: T.hero + 1.7, type: 'shimmer', gain: 0.7 },
      // The stopwatch ticks while the camera holds on it.
      ...[1, 2].map(n => ({ t: tPr(pr.copy) + n, type: 'tick', gain: 0.55 })),
      { t: at.drop, type: 'thud', gain: 0.9 },
      { t: at.arrived - 0.6, type: 'pop', gain: 0.8 },
      { t: T.wall, type: 'impact', gain: 0.8 },
      { t: T.end - 0.4, type: 'reverse', dur: 0.4 },
      { t: T.end, type: 'impact', gain: 1 },
    ],
  }
}
