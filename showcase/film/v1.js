// Bob's Bench launch film, v1 timeline ported onto the kit (kit.js documents
// every object used here). Music is 100 BPM, so one bar is 2.4 s.
export const bpm = 100

export default function film(k) {
  const { E, B, aim, presses, mark, prog, mix } = k
  const DURATION = 66.8
  const CAP_TOP = { x: 960, y: 792, w: 1500, rx: 0, ry: 0, rz: 0, o: 1 }

  const add = 'add'
  const addPress = presses(add)
  const tCopy = B(10) + (presses('prompts')[2] ?? 3.35)
  const tDialog = mark(add, 'dialog')
  const tResults = mark(add, 'results')
  const tScored = mark(add, 'scored')
  const tViewer = mark(add, 'viewer')
  // The add shot runs from bar 12 into the cut at bar 18, untrimmed.
  const addStart = B(12)
  const addEnd = B(18)
  const addFilm = st => addStart + st
  const fDialog = addFilm(tDialog)
  const fScored = addFilm(tScored)
  const fViewer = addFilm(tViewer)
  const fPick = addFilm(addPress[0] ?? tDialog + 0.6)
  const fAstra = addFilm(addPress[1] ?? tResults + 0.6)
  const fEffort = addFilm(addPress[2] ?? tResults + 1.4)
  const compareSplit = B(18) + (presses('compare')[0] ?? 3.1)
  // The overview switches from the terrain to the heatmap here.
  const tHeat = 13.55 + (presses('overview')[0] ?? 3.9)

  const windows = [
    {
      shot: 'overview',
      from: 13.55,
      to: B(10),
      cam: [
        [13.55, { x: 960, y: 1330, w: 1320, rx: 42, ry: 0, rz: 0, o: 0 }],
        [13.95, { x: 960, y: 1060, w: 1380, rx: 32, ry: 0, rz: 0, o: 1 }, E.linear],
        [15.5, { x: 960, y: 612, w: 1560, rx: 9, ry: 0, rz: 0, o: 1 }, E.ease],
        [tHeat + 0.05, { x: 960, y: 598, w: 1610, rx: 2.5, ry: 0, rz: 0, o: 1 }, E.smooth],
        [tHeat + 1.05, CAP_TOP, E.inout],
        [B(10), { ...CAP_TOP, w: 1530, y: 800 }, E.linear],
      ],
    },
    {
      shot: 'prompts',
      from: B(10),
      to: B(12),
      cam: [
        [B(10), { ...CAP_TOP, w: 1530, y: 800 }],
        [B(10) + 0.9, CAP_TOP, E.inout],
        [tCopy + 0.1, CAP_TOP],
        [tCopy + 1.15, aim(1150, 31, 1010, 400, 1.9), E.inout],
        [B(12), aim(1150, 31, 1000, 404, 1.94), E.linear],
      ],
    },
    {
      shot: add,
      from: addStart,
      to: addEnd + 0.55,
      chip: { note: '5.7 KB' },
      cam: [
        [addStart, CAP_TOP],
        [fDialog - 0.55, CAP_TOP],
        [fDialog + 0.2, aim(720, 452, 1150, 552, 1.16), E.inout],
        [fPick + 0.25, aim(720, 452, 1150, 552, 1.16)],
        [fPick + 0.95, aim(735, 470, 1150, 560, 1.55), E.inout],
        [fAstra + 0.35, aim(735, 470, 1150, 560, 1.58), E.linear],
        [fAstra + 1.1, aim(720, 452, 1150, 552, 1.18), E.inout],
        [fScored + 0.5, aim(720, 452, 1150, 552, 1.2), E.linear],
        [fViewer - 0.15, aim(720, 452, 1150, 552, 1.2)],
        [fViewer + 0.6, CAP_TOP, E.inout],
        [addEnd, { ...CAP_TOP, w: 1540, y: 800 }, E.linear],
        [addEnd + 0.55, { ...CAP_TOP, w: 1540, y: 800, x: 960 - 1500, ry: 12, o: 1 }, E.glide],
      ],
    },
    {
      shot: 'compare',
      from: B(18),
      to: B(21) + 0.55,
      time: { start: 0.15 },
      cam: [
        [B(18), { ...CAP_TOP, x: 960 + 1560, ry: -12 }],
        [B(18) + 0.55, CAP_TOP, E.glide],
        [compareSplit, { ...CAP_TOP, w: 1530 }, E.linear],
        [compareSplit + 0.8, { ...CAP_TOP, w: 1600, y: 770 }, E.inout],
        [B(21), { ...CAP_TOP, w: 1620, y: 762 }, E.linear],
        [B(21) + 0.55, { ...CAP_TOP, w: 1620, y: 762, x: 960 - 1560, ry: 12 }, E.glide],
      ],
    },
    {
      shot: 'models',
      from: B(21),
      to: B(23) + 0.55,
      time: { start: 0.1 },
      cam: [
        // Leave the left third clear for the caption.
        [B(21), { x: 1262 + 1500, y: 560, w: 1270, rx: 3, ry: -22, rz: 0, o: 1 }],
        [B(21) + 0.6, { x: 1262, y: 560, w: 1270, rx: 3, ry: -17, rz: 0, o: 1 }, E.glide],
        [B(23), { x: 1250, y: 556, w: 1310, rx: 2, ry: -13, rz: 0, o: 1 }, E.linear],
        [B(23) + 0.55, { x: 1250 - 1700, y: 556, w: 1310, rx: 2, ry: 6, rz: 0, o: 1 }, E.glide],
      ],
    },
    {
      shot: 'leaderboard',
      from: B(23),
      to: B(25),
      time: { start: 0.05 },
      cam: [
        [B(23), { ...CAP_TOP, x: 960 + 1600, ry: -12 }],
        [B(23) + 0.6, CAP_TOP, E.glide],
        [B(25), { ...CAP_TOP, w: 1580, y: 776 }, E.linear],
      ],
    },
    {
      shot: 'palette',
      from: B(25),
      to: B(26),
      time: { start: 0.12 },
      cam: [
        [B(25), { x: 960, y: 800, w: 1560, rx: 0, ry: 0, rz: 0, o: 1 }],
        [B(26), { x: 960, y: 740, w: 1740, rx: 0, ry: 0, rz: 0, o: 1 }, E.inout],
      ],
    },
  ].map(w => ({ type: 'window', ...w }))

  const cap = (from, to, pos, y, lines, extra = {}) => ({ type: 'caption', from, to, pos, y, lines, ...extra })
  const captions = [
    cap(0.45, 4.45, 'center', 470, [['Every few weeks, there’s a new frontier model.']]),
    cap(4.85, 9.25, 'center', 430, [['Leaderboards tell you how it scores.'], ['Not how it does on your own work.', 'soft', 1.0]]),
    cap(tHeat + 0.3, B(10) - 0.05, 'top', 120, [['Every model on every prompt, at a glance.']]),
    cap(B(10) + 0.5, tCopy - 0.1, 'top', 120, [['Keep the prompts you test with.']], { eyebrow: ['01', 'Prompts'] }),
    cap(tCopy + 0.05, B(12) - 0.05, 'top', 120, [['Copy one, and the clock starts.']], { eyebrow: ['01', 'Prompts'] }),
    cap(addStart + 0.15, fDialog - 0.25, 'top', 120, [['Drop in whatever the model made.']], { eyebrow: ['02', 'Results'] }),
    cap(fDialog + 0.1, fEffort - 0.15, 'left', 380, [['Pick the model.'], ['Its scores and prices', 'soft', 0.5], ['come with it.', 'soft', 0.5]], { eyebrow: ['02', 'Results'], scrim: true }),
    cap(fEffort - 0.15, fViewer - 0.2, 'left', 380, [['Time taken is'], ['already filled in.'], ['Then set the reasoning and the score.', 'small', 0.45]], { eyebrow: ['02', 'Results'], scrim: true }),
    cap(fViewer + 0.3, addEnd - 0.05, 'top', 120, [['Every output runs live, at any size.']], { eyebrow: ['02', 'Results'] }),
    cap(B(18) + 0.35, B(21) - 0.05, 'top', 120, [['Put every model side by side.']], { eyebrow: ['03', 'Compare'] }),
    cap(B(21) + 0.4, B(23) - 0.05, 'left', 382, [['Artificial Analysis'], ['and Arena, built in.'], ['Intelligence, cost, speed\nand votes for every model.', 'small', 0.6]], { eyebrow: ['04', 'Models'] }),
    cap(B(23) + 0.4, B(25) - 0.05, 'top', 120, [['See where the frontier is.']], { eyebrow: ['05', 'Leaderboard'] }),
    cap(B(25) + 0.15, B(26) - 0.04, 'top', 120, [['One keystroke from anything.']]),
  ]

  // v1 background: terrain brightest in the cold open and on the end card.
  const terrain = t => ({
    a: t < 14.4 ? E.smooth(prog(t, 0.2, 3.2)) * (1 - 0.35 * prog(t, 9.6, 13.0)) * (1 - E.inout(prog(t, 13.4, 15.2)) * 0.82) : t < 60 ? 0.18 * (1 - prog(t, 15.2, 18)) : E.smooth(prog(t, 60, 61.4)) * (1 - prog(t, 65.4, 66.6)),
    lift: t < 14.4 ? 0.02 * Math.sin(t * 0.2) : 0.07,
    halo: t < 9.6 ? { y: 452, rx: 820, ry: 170, a: 0.6 } : t < 14.4 ? { y: 548, rx: 820, ry: 210, a: 1 } : { y: 556, rx: 860, ry: 250, a: 1 },
  })
  const pulseOf = t => Math.max(Math.exp(-Math.max(0, t - 9.6) * 2.2) * (t >= 9.6 ? 1 : 0), t >= 60 ? Math.exp(-(t - 60) * 2.2) : 0)
  const glow = t => {
    const p = pulseOf(t)
    return t < 13 ? 0.35 + 0.65 * p : t < 60 ? 1 : 0.6 + 0.4 * p
  }

  return {
    duration: DURATION,
    audioFade: 2.2,
    // v1 had no motion blur and drew the pointer in app space; keep both for parity.
    motionBlur: false,
    cursor: { constant: false, hideFast: false },
    background: { terrain, glow, glowPulse: 0, vignette: 0, grain: 0.38, parallax: 0 },
    pulse: [
      { t: 9.6, amp: 1, decay: 2.2 },
      { t: 60, amp: 1, decay: 2.2 },
    ],
    items: [
      ...windows,
      ...captions,
      { type: 'logo', from: 9.6, to: 14.05, out: 0.7, tag: 'Your own benchmark for AI models.' },
      { type: 'logo', from: 60.0, to: 66.5, out: 0.95, tag: 'Your models. Your prompts. Your verdict.', foot: { at: 61.9 } },
      { type: 'flash', at: 9.6, amp: 0.2, decay: 7, attack: 0.03 },
      { type: 'flash', at: 60.0, amp: 0.2, decay: 7, attack: 0.03 },
      { type: 'black', from: 0, to: 0.5, fadeOut: 0.5 },
      { type: 'black', from: 59.86, to: 60 },
      { type: 'black', from: 66.2, to: 99, fadeIn: 0.6 },
    ],
    marks: { tCopy, fDialog, fViewer },
    song: [
      { bar: 1, section: 'intro' },
      { bar: 5, section: 'drop' },
      { bar: 7, section: 'groove' },
      { bar: 26, section: 'outro' },
    ],
  }
}
