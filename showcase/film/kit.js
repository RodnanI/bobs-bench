/* ============================================================================
   Bob's Bench film kit: a deterministic compositor for launch films.

   KIT API ---------------------------------------------------------------------
   Files: kit.js (engine, this file), kit-core.js (easing, tracks, matrices),
   kit-text.js (type items), kit-bg.js (terrain, glow, vignette, grain),
   film.css (all styles), index.html (loads kit.js). A timeline is a module in
   this folder, picked with ?timeline=<name> (default `film`) in the page and
   `node render.mjs --timeline <name>`. film.js = the v1 film, demo.js = a demo.

   1. TIMELINE MODULE
     export const bpm = 120            // default 120; beatsPerBar default 4
     export default function (k) { return { duration: 78, ...fields } }
   `k` (helpers): k.B(n) / k.bar(n, beat=1) -> seconds where bar n (beat b)
   starts; k.beat, k.barLen; k.E (easings); k.prog(t,a,b), k.mix, k.clamp,
   k.smoothstep; k.shot(name) -> {frames, fps, duration, width, height,
   marks{label: s}, presses[s], keys[[s, key]], cursor} or null; k.mark(shot,
   label) -> s; k.presses(shot) -> [s]; k.shots() -> names;
   k.aim(ax, ay, fx, fy, s, extra) -> window key placing app point (ax,ay) at
   frame point (fx,fy) at scale s; k.beats(barA, barB, {amp=.5, decay=5,
   every=1}) -> pulse list; k.sweep(t, dur=1.1) -> sheen keys to spread into cam.
   Times are film seconds. The frame is 1920x1080 CSS px (x right, y down).

   2. TOP-LEVEL FIELDS (defaults)
     duration      seconds (required)            fps         60
     song          [{bar, section}] for score.json (bar numbers are 1-based)
     marks         {} free values shown to render.mjs (logged with --stills)
     audioFade     0    seconds of audio fade-out at the end of a full render
     perspective   2600 px, shared by every scene (scene.perspective overrides)
     origin        [960, 410.4] perspective origin, px (v1: 50% 38%)
     motionBlur    true; mbThreshold 3 (px of travel per exposure before any
                   blur starts); shutter 0.5 (exposure = shutter / fps)
     cursor        {constant=true (pointer keeps ~size px on screen), size=1.04,
                   min=.5, max=1.3 (clamp of the compensation), hideBelow=.28
                   (fade out when the window scale is below this), hideFast=true
                   (fade out when the window moves faster than fastFrom=8 ..
                   fastTo=22 px per exposure)}
     camera        film camera keys (fields like a scene camera), on top of all
     background    {terrain, glow, glowPulse, vignette, grain, parallax}, below
     pulse         [{t, amp=1, decay=2.2} | t]: beat flashes of terrain + glow
     scenes        [scene]  (below)
     items         [item]   windows here live in an implicit root scene
     transitions   [transition]
     sfx           [{t, type, gain, pan, dur, dir}] explicit sound events

   3. KEYFRAMES. Any animated field takes keys [[t, {field: v, ...}, ease], ...].
   Each field interpolates on its own between the keys that mention it, with the
   ease of the key it moves to (name or function, default 'inout'). Before the
   first key the field holds its first value, after the last its last. A plain
   object = constant; a function t => ({...}) = computed. Scalars (glow,
   vignette) take a number, [[t, v, ease], ...] or t => v.
   Easings k.E: linear ease inout glide out in smooth expo whip dive back step.

   4. SCENE  {id, from, to, items, camera, pivot, perspective, origin, floor,
              zsort, order}
     from/to   default: end of the previous scene / start of the next one
     items     windows and type items; their from/to default to the scene's
     camera    keys of {x, y, z (dolly toward the viewer), rx, ry, rz (orbit,
               degrees, about pivot), zoom (2D, about origin), persp}
     pivot     [x, y, z] orbit centre, default [960, 540, 0]
     floor     y (px) of the reflection floor; default each window's bottom edge
     zsort     false: windows stack by `order` (default list order);
               true: by depth from the camera (use for walls and flythroughs)
     order     stacking of scenes (default list order, later on top)

   5. WINDOW ITEM {type:'window', shot, id, from, to, time, cam, overlays,
                   cursor, sfx, gain, mb, chip, floor, order, + key defaults}
     shot      folder in .cache/frames (shot.json + %05d.jpg)
     id        name for callouts, zoom targets and debug (default scene.shot.i)
     time      shot seconds as a function of film time t. Default t - from
               (plays from the window's start). {start=0, rate=1, from}: start +
               (t - from) * rate. A number: freeze frame. Keys [[t, shotSec,
               ease], ...]: holds (repeat a value), speed ramps (eased keys).
               A function t => shotSec. Clamped to the shot's frames.
     cam       keys of {x, y (window centre, px), z (px, + toward viewer), w
               (displayed width, px; or s = scale, w = s * 1440), rx, ry, rz
               (degrees), o (opacity 0..1), blur (depth of field, screen px),
               sheen (0..1 progress of a light sweep; 0 and 1 = off), reflect
               (floor reflection opacity, 0 = off; .25-.35 looks right), shadow
               (0..1), radius (px, default 16), dim (0..1 darken), halo (0..1
               soft light behind, default 1)}. Defaults x 960, y 540, w 1440.
               v1 names cx/cy are accepted.
     overlays  ['shot' | {shot, offset=0, fade=[.85, 1.05], always}]: macro
               shots whose shot.json has clip {x, y, width, height} (app CSS px)
               and dpr (e.g. 6) and start (base shot frame of its frame 0). The
               overlay draws exactly over its clip rect and fades in once the
               base frames are magnified past fade[0]..fade[1] device px per
               base px, so zooming in reveals sharper pixels without a cut.
     cursor    true: draw the recorded pointer (cursor log), with press squash,
               click ripple and the file chip of drags. chip: {note: '5.7 KB'}
     sfx       true: clicks/keys of this window go to the score; gain scales them
     mb        1: motion blur amount for this window (0 = never blur)

   6. TYPE ITEMS (all have from, to; in/out = entrance/exit seconds; x, y px)
     caption   v1 eyebrow + headline, words blur in one by one (v1 style):
               lines [[text, kind('' | 'soft' |
               'small'), delay]], pos 'top' | 'center' | 'left', y, eyebrow
               ['01', 'Prompts'], scrim (true | css background), in .95 out .42.
               Neighbours with the same eyebrow/pos/y keep the eyebrow up.
     statement big lines revealed through a mask, line by line: lines [..],
               soft [indexes in grey], size 112, weight 620, align 'center',
               x 960, y 540 (block centre), stagger .13, in .85, out .5,
               exit 'up' | 'fade', scrim (number = darkness of a soft pool)
     kicker    small tracked-out label: text, size 20, mono true, color,
               tracking [from, to] em [.62, .26], in 1.1, out .45
     feature   lower-left title: num '01', label, title, sub, size 64,
               x 120, y 940 (top of the block), scrim, out .45
     slot      slot-machine line: items [strings, lands on the last], loops 1
               (extra full cycles), start (roll start, from+.15), land (to-.9),
               ease (default quartic out), size 72, before/after (static text
               beside the reel), align, ticks true (a `tick` sfx per step),
               tickGain .5, in .7, out .45
     odometer  rolling digits: keys [[t, value, ease]] (or value), decimals 0,
               prefix, suffix, comma true, size 72, color, stagger .08 s per
               column, spin 1 (extra turns of the lower columns), in .6, out .45
     callout   label + leader line to a point: win (window id) + at [ax, ay]
               (app px; tracks the camera) or at [x, y] screen px without win;
               label, sub, offset [dx, dy] of the label from the point (default
               [-240, -120]) or pos [x, y] absolute, pill true, in .9, out .35
     logo      mark draws, wordmark rises, tag line: tag, word ('Bob’s Bench'),
               foot {text, code, at} (the `npm start` chip), y (shift down,
               px), out .7
     custom    {html, style, draw(node, t, frameState)}: your own element
     black     {from, to, fadeIn, fadeOut, color}: full-frame cover
     flash     {at, amp .2, decay 7, attack .03}: white flash
     sfx       {at | t, sound: 'impact', gain, pan, dur, dir}: a sound event
   Any type item can carry sfx: 'pop' | {type, gain, ...} | [...], played at from.

   7. TRANSITIONS {type, at, dur, out, in, ease, sfx}
     `out`/`in` = scene ids; default the scenes that end/start at `at`.
     The kit keeps both scenes alive for the overlap. sfx: false = silent,
     or an event {type, ...} to replace the default sound.
     whip      at = centre, dur .5, dir 1 (1 = content moves left) | -1, axis
               'x' | 'y', dist 1.15 (frame widths), tilt 8 deg. Motion blur and
               terrain parallax follow. Sound: whoosh (dur, dir).
     zoom      zoom-through: at = centre, dur .9, target {win, at:[ax, ay]} (or
               [x, y]), scale 6, match true + into (window id in the next scene):
               the next window grows out of the target point and lands exactly
               where its own keys put it. fadeOut [.5, .82], fadeIn [.3, .62]
               (fractions of dur). Sound: whoosh.
     dissolve  at = centre, dur .6: cross-dissolve.
     dip       at = middle, dur .8, color '#000': through black (scenes switch
               at `at`).
     iris      circle reveal of the next scene: at = start, dur .8, from {win,
               at} or [x, y], feather 2 px, ring .6 (outline opacity), grow 0
               (extra zoom of the new scene, e.g. .08). Sound: swipe.
     cut       at: hard cut (scenes switch by their from/to); kick .04 = a small
               zoom punch on the new scene, kickDur .45; flash .15 = white hit.

   8. BACKGROUND {terrain, glow=.6, glowPulse=.5, vignette=0, grain=.38,
                  parallax=.12}
     terrain   keys of {a (opacity 0..1), lift (-.1..+.1 of frame height), amp 1,
               speed 1, pulse 1 (pulse response), halo {y, rx, ry, a} (dark pool
               behind centred type)} or t => ({...}). Whips and scene cameras
               slide it (parallax x px per camera px).
     glow      top light 0..1; vignette 0..1 (corners); grain: static plate
               opacity (never animated).

   9. SOUND: film.score() -> {bpm, duration, song, sfx}. sfx collects clicks
   (presses of visible pointers, pan = screen x, gain by size), keys (shot.json
   keys [[frame, key]]), transition sounds, slot ticks, item sfx and the
   timeline sfx; sorted, same-type events closer than 30 ms merged.

   10. PAGE API window.film: ready, duration, fps, bpm, render(t) (async; draws
   exactly frame t, no state needed), score(), evaluate(t) (window states),
   plan() (proxy use). ?debug: overlay with time, bar.beat.16th, section,
   scenes, windows (frame, motion blur) and items, plus a scrubber (Space plays,
   arrows step a frame, Shift+arrows a beat; ?t=12.5 to start there);
   ?debug=macro outlines macro overlays.
   ============================================================================ */
import { W, H, E, easeOf, clamp, mix, prog, smoothstep, track, scalar, M, el, esc, css, px, show } from './kit-core.js'
import { makeBackground } from './kit-bg.js'
import { TEXT_TYPES, linkCaptions } from './kit-text.js'

const params = new URLSearchParams(location.search)
const DEBUG = params.has('debug')
const DEBUG_MACRO = params.get('debug') === 'macro'
const INTERACTIVE = DEBUG && !params.has('render')
const DPR = window.devicePixelRatio || 1
const NS = 'http://www.w3.org/2000/svg'

/* ---------- Stage ---------- */
const stage = document.getElementById('stage') || el('div', '', document.body)
stage.id = 'stage'
const bgr = makeBackground(stage)
const world = el('div', '', stage)
world.id = 'world'
const fxSvg = document.createElementNS(NS, 'svg')
fxSvg.id = 'fx'
fxSvg.setAttribute('width', W)
fxSvg.setAttribute('height', H)
fxSvg.setAttribute('viewBox', `0 0 ${W} ${H}`)
stage.append(fxSvg)
const textLayer = el('div', '', stage)
textLayer.id = 'text'
const flashEl = el('div', '', stage)
flashEl.id = 'flash'
const fadeEl = el('div', '', stage)
fadeEl.id = 'fade'
const debugEl = DEBUG ? el('div', '', stage) : null
if (debugEl) debugEl.id = 'kdebug'
const defs = document.createElementNS(NS, 'svg')
defs.setAttribute('width', 0)
defs.setAttribute('height', 0)
defs.style.position = 'absolute'
defs.innerHTML = '<defs></defs>'
document.body.append(defs)
const defsRoot = defs.firstChild

/* Blur filters: one SVG feGaussianBlur per user, anisotropic (x, y). */
let filterSeq = 0
function makeFilter(node, region = 0.3) {
  const id = 'kf' + filterSeq++
  const f = document.createElementNS(NS, 'filter')
  f.id = id
  f.setAttribute('color-interpolation-filters', 'sRGB')
  f.innerHTML = '<feGaussianBlur stdDeviation="0 0"/>'
  defsRoot.append(f)
  const blur = f.firstChild
  let last = ''
  return {
    id,
    // Blur by (sx, sy) local px. `box` = [w, h] of the element grows the filter region to fit.
    set(sx, sy, box) {
      sx = Math.max(0, sx)
      sy = Math.max(0, sy)
      const on = sx > 0.12 || sy > 0.12
      let mode = 'none'
      if (on) {
        if (Math.abs(sx - sy) < 0.06 * Math.max(sx, sy) + 0.05) mode = `blur(${((sx + sy) / 2).toFixed(2)}px)`
        else {
          const key = `${sx.toFixed(2)} ${sy.toFixed(2)}`
          if (key !== last) {
            last = key
            blur.setAttribute('stdDeviation', key)
            const kx = box ? (3.2 * sx) / box[0] + 0.01 : region
            const ky = box ? (3.2 * sy) / box[1] + 0.01 : region * 2
            f.setAttribute('x', (-kx * 100).toFixed(2) + '%')
            f.setAttribute('width', (100 + 200 * kx).toFixed(2) + '%')
            f.setAttribute('y', (-ky * 100).toFixed(2) + '%')
            f.setAttribute('height', (100 + 200 * ky).toFixed(2) + '%')
          }
          mode = `url(#${id})`
        }
      }
      if (node) css(node, 'filter', mode)
      return mode
    },
  }
}
const bgBlur = (() => {
  const f = document.createElementNS(NS, 'filter')
  f.id = 'kmb-bg'
  f.setAttribute('x', '-5%')
  f.setAttribute('width', '110%')
  f.setAttribute('color-interpolation-filters', 'sRGB')
  f.innerHTML = '<feGaussianBlur stdDeviation="0 0" edgeMode="duplicate"/>'
  defsRoot.append(f)
  return f.firstChild
})()

/* ---------- Shots ---------- */
const DEFAULT_SHOTS = ['overview', 'prompts', 'add', 'compare', 'models', 'leaderboard', 'results', 'palette']
const shots = {}
let proxyLevels = {}
async function loadShots() {
  const idx = await fetch('/frames/index.json')
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
  proxyLevels = Object.fromEntries(Object.entries(idx?.proxies || {}).map(([k, v]) => [k, [...v].sort((a, b) => a - b)]))
  const names = idx?.shots || DEFAULT_SHOTS
  await Promise.all(
    names.map(async name => {
      const res = await fetch(`/frames/${name}/shot.json`).catch(() => null)
      if (!res?.ok) return
      const j = await res.json()
      const cursor = j.cursor || []
      const presses = []
      for (let i = 1; i < cursor.length; i++) if (cursor[i][2] && !cursor[i - 1][2]) presses.push(i)
      shots[name] = { name, fps: j.fps || 60, frames: j.frames, width: j.width || 1440, height: j.height || 900, dpr: j.dpr || 2, marks: j.marks || {}, cursor, presses, keys: j.keys || [], clip: j.clip || null, start: j.start || 0 }
    })
  )
}
const pad = f => String(f).padStart(5, '0')
const frameUrl = (shot, f, level) => (level ? `/proxy/${shot}/${level}/${pad(f)}.jpg` : `/frames/${shot}/${pad(f)}.jpg`)
const decoded = new Map()
let decodeBudget = 32
function decode(url) {
  let p = decoded.get(url)
  if (p) {
    decoded.delete(url)
    decoded.set(url, p)
    return p
  }
  const img = new Image()
  img.src = url
  p = img.decode().then(
    () => img,
    () => img
  )
  decoded.set(url, p)
  while (decoded.size > decodeBudget) decoded.delete(decoded.keys().next().value)
  return p
}
function setImg(img, url, waits) {
  if (img._src === url) return
  img._src = url
  waits.push(
    decode(url).then(() => {
      if (img._src !== url) return
      img.src = url
      return img.decode().catch(() => {})
    })
  )
}

/* ---------- The built film ---------- */
let film = null
const FPS_DEFAULT = 60

function helpers(mod) {
  const bpm = mod.bpm ?? 120
  const perBar = mod.beatsPerBar ?? 4
  const beatLen = 60 / bpm
  const barLen = beatLen * perBar
  const bar = (n, b = 1) => (n - 1) * barLen + (b - 1) * beatLen
  const info = name => {
    const s = shots[name]
    if (!s) return null
    return {
      name,
      frames: s.frames,
      fps: s.fps,
      duration: s.frames / s.fps,
      width: s.width,
      height: s.height,
      marks: Object.fromEntries(Object.entries(s.marks).map(([k, f]) => [k, f / s.fps])),
      presses: s.presses.map(f => f / s.fps),
      keys: s.keys.map(([f, k]) => [f / s.fps, k]),
      cursor: s.cursor,
    }
  }
  return {
    E,
    clamp,
    mix,
    prog,
    smoothstep,
    W,
    H,
    bpm,
    beat: beatLen,
    barLen,
    bar,
    B: n => bar(n),
    shot: info,
    shots: () => Object.keys(shots),
    mark: (name, label) => (shots[name]?.marks?.[label] ?? 0) / (shots[name]?.fps || 60),
    presses: name => info(name)?.presses || [],
    // Place app point (ax, ay) at film point (fx, fy) at scale s (v1 helper).
    aim: (ax, ay, fx, fy, s, extra = {}) => ({ x: fx - ax * s + 720 * s, y: fy - ay * s + 450 * s, w: 1440 * s, rx: 0, ry: 0, rz: 0, o: 1, ...extra }),
    // Beat pulses: one per beat from bar a to bar b (exclusive).
    beats: (a, b, o = {}) => {
      const out = []
      const every = o.every ?? 1
      for (let t = bar(a); t < bar(b) - 1e-6; t += beatLen * every) out.push({ t: +t.toFixed(6), amp: o.amp ?? 0.5, decay: o.decay ?? 5 })
      return out
    },
    // A sheen sweep as cam keys: spread into a window's cam list.
    sweep: (t, dur = 1.1) => [
      [t, { sheen: 0 }, 'linear'],
      [t + dur, { sheen: 1 }, E.inout],
    ],
  }
}

const WIN_DEFAULTS = { x: 960, y: 540, z: 0, w: 1440, rx: 0, ry: 0, rz: 0, o: 1, blur: 0, sheen: 0, reflect: 0, shadow: 1, radius: 16, dim: 0, halo: 1 }
const CAM_DEFAULTS = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, zoom: 1 }
function normWinKey(aw) {
  return v => {
    const o = { ...v }
    if (o.cx != null && o.x == null) o.x = o.cx
    if (o.cy != null && o.y == null) o.y = o.cy
    delete o.cx
    delete o.cy
    if (o.s != null && o.w == null) o.w = o.s * aw
    delete o.s
    return o
  }
}
function timeMap(spec, from, fps) {
  if (spec == null) return t => t - from
  if (typeof spec === 'number') return () => spec
  if (typeof spec === 'function') return spec
  if (Array.isArray(spec)) return scalar(spec)
  const start = spec.start ?? 0
  const rate = spec.rate ?? 1
  const t0 = spec.from ?? from
  return t => start + (t - t0) * rate
}

function build(mod, tl) {
  const k = helpers(mod)
  const fps = tl.fps ?? FPS_DEFAULT
  const duration = tl.duration
  const f = {
    name: params.get('timeline') || 'film',
    fps,
    duration,
    bpm: tl.bpm ?? k.bpm,
    barLen: k.barLen,
    beat: k.beat,
    song: tl.song || [],
    perspective: tl.perspective ?? 2600,
    origin: tl.origin ?? [960, 410.4],
    shutter: tl.shutter ?? 0.5,
    mbMin: tl.motionBlur === false ? Infinity : (tl.mbThreshold ?? 3),
    cursorMode: tl.cursor || {},
    camera: track(tl.camera || null, CAM_DEFAULTS),
    scenes: [],
    windows: [],
    texts: [],
    transitions: [],
    sfx: tl.sfx || [],
    pulses: (tl.pulse || []).map(p => (typeof p === 'number' ? { t: p, amp: 1, decay: 2.2 } : { amp: 1, decay: 2.2, ...p })),
    blacks: [],
    flashes: [],
    bg: tl.background || {},
    audioFade: tl.audioFade ?? 0,
    marks: tl.marks || {},
  }
  film = f
  const bg = f.bg
  f.terrain = typeof bg.terrain === 'function' ? bg.terrain : track(bg.terrain || { a: 0 }, { a: 0, lift: 0, amp: 1, speed: 1 })
  if (typeof bg.terrain === 'function') {
    const fn = bg.terrain
    f.terrain = { at: fn }
  }
  f.glow = scalar(bg.glow, 0.6)
  f.glowPulse = bg.glowPulse ?? 0.5
  f.vignette = scalar(bg.vignette, 0)
  f.grain = bg.grain ?? 0.38
  f.parallax = bg.parallax ?? 0.12

  // Scenes: explicit ones plus an implicit root for top-level windows.
  const list = tl.scenes || []
  const root = { id: '_root', from: 0, to: duration, items: (tl.items || []).filter(i => i.type === 'window'), order: -1 }
  const sceneSpecs = [root, ...list]
  list.forEach((s, i) => {
    if (s.from == null) s.from = i ? (list[i - 1].to ?? 0) : 0
  })
  list.forEach((s, i) => {
    if (s.to == null) s.to = list[i + 1]?.from ?? duration
  })
  sceneSpecs.forEach((s, i) => {
    const sc = {
      id: s.id ?? 'scene' + i,
      from: s.from,
      to: s.to,
      vFrom: s.from,
      vTo: s.to,
      order: s.order ?? i,
      camera: track(s.camera || null, { ...CAM_DEFAULTS, px: s.pivot?.[0] ?? 960, py: s.pivot?.[1] ?? 540, pz: s.pivot?.[2] ?? 0 }),
      perspective: s.perspective ?? f.perspective,
      origin: s.origin ?? f.origin,
      floor: s.floor,
      zsort: !!s.zsort,
      windows: [],
      trans: [],
      el: el('div', 'kscene', world),
    }
    sc.el.style.zIndex = String(10 + sc.order + 1)
    sc.el.dataset.id = sc.id
    f.scenes.push(sc)
    const items = s === root ? s.items : s.items || []
    items.forEach((it, j) => {
      if (it.type === 'window' || (it.shot && !it.type)) addWindow(sc, it, j)
      else addText(it, sc)
    })
  })
  for (const it of tl.items || []) if (it.type !== 'window') addText(it, null)

  // Transitions.
  for (const tr of tl.transitions || []) addTransition(tr)
  // Windows inherit their scene's extended span when they touch its edges.
  for (const w of f.windows) {
    const sc = w.scene
    w.vFrom = w.from <= sc.from + 1e-6 ? Math.min(w.from, sc.vFrom) : w.from
    w.vTo = w.to >= sc.to - 1e-6 ? Math.max(w.to, sc.vTo) : w.to
  }
  // Text instances (after fonts and layout are ready).
  linkCaptions(f.texts.filter(t => t.type === 'caption').map(t => t.spec))
  for (const t of f.texts) {
    const make = TEXT_TYPES[t.type]
    if (!make) throw new Error('Unknown item type: ' + t.type)
    t.inst = make(t.spec, textCtx)
    t.span = t.inst.span ? t.inst.span() : [t.spec.from, t.spec.to]
    for (const n of t.inst.nodes) n.style && (n.style.display = 'none')
    t.shown = false
  }
  decodeBudget = Math.max(32, f.windows.length * 3 + 8)
  return f

  function addWindow(sc, it, j) {
    const sh = shots[it.shot]
    const aw = sh?.width || 1440
    const ah = sh?.height || 900
    const w = {
      id: it.id ?? `${sc.id}.${it.shot}.${j}`,
      spec: it,
      scene: sc,
      shot: it.shot,
      aw,
      ah,
      from: it.from ?? sc.from,
      to: it.to ?? sc.to,
      order: it.order ?? j,
      cam: track(it.cam || {}, { ...WIN_DEFAULTS, w: aw, ...pick(it, ['blur', 'sheen', 'reflect', 'shadow', 'radius', 'dim', 'halo']) }, normWinKey(aw)),
      mb: it.mb ?? 1,
      cursor: it.cursor ?? true,
      sfx: it.sfx ?? true,
      floor: it.floor,
      chip: it.chip || {},
      overlays: (it.overlays || []).map(o => (typeof o === 'string' ? { shot: o } : o)),
    }
    w.time = timeMap(it.time, w.from, fps)
    sc.windows.push(w)
    f.windows.push(w)
  }
  function addText(it, sc) {
    const spec = { ...it }
    if (spec.from == null) spec.from = sc ? sc.from : 0
    if (spec.to == null) spec.to = sc ? sc.to : duration
    if (it.type === 'black') return f.blacks.push(spec)
    if (it.type === 'flash') return f.flashes.push({ amp: 0.2, decay: 7, attack: 0.03, ...spec, at: spec.at ?? spec.from })
    if (it.type === 'sfx') {
      const { sound, at, from, to, type, ...rest } = spec
      return f.sfx.push({ t: it.t ?? at ?? from, type: sound, ...rest })
    }
    f.texts.push({ type: it.type, spec })
  }
  function addTransition(spec) {
    const type = spec.type
    const DUR = { whip: 0.5, zoom: 0.9, dissolve: 0.6, dip: 0.8, iris: 0.8, cut: 0 }
    const ALIGN = { whip: 0.5, zoom: 0.5, dissolve: 0.5, dip: 0.5, iris: 0, cut: 0 }
    if (!(type in DUR)) throw new Error('Unknown transition: ' + type)
    const dur = spec.dur ?? DUR[type]
    const t0 = spec.start ?? spec.at - dur * ALIGN[type]
    const find = id => f.scenes.find(s => s.id === id)
    const out = spec.out ? find(spec.out) : f.scenes.find(s => s !== f.scenes[0] && Math.abs(s.to - spec.at) < 1e-3)
    const inn = spec.in ? find(spec.in) : f.scenes.find(s => s !== f.scenes[0] && Math.abs(s.from - spec.at) < 1e-3)
    const tr = {
      ...spec,
      type,
      dur,
      t0,
      t1: t0 + dur,
      out,
      in: inn,
      ease: easeOf(spec.ease || { whip: E.whip, zoom: E.dive, dissolve: E.smooth, dip: E.smooth, iris: E.inout, cut: E.linear }[type]),
      dir: spec.dir ?? 1,
    }
    f.transitions.push(tr)
    if (type !== 'dip' && type !== 'cut') {
      if (out) out.vTo = Math.max(out.vTo, tr.t1)
      if (inn) inn.vFrom = Math.min(inn.vFrom, tr.t0)
    }
    if (out) out.trans.push(tr)
    if (inn && inn !== out) inn.trans.push(tr)
    if (type === 'dip') f.blacks.push({ from: tr.t0, to: tr.t1, dip: tr, color: spec.color })
    if (type === 'cut' && spec.flash) f.flashes.push({ at: spec.at, amp: spec.flash, decay: 7, attack: 0.02 })
  }
}
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] != null).map(k => [k, o[k]]))

/* ---------- Cameras and transitions ---------- */
function view(c) {
  let m = M.T(-(c.x || 0), -(c.y || 0), c.z || 0)
  if (c.rx || c.ry || c.rz) {
    const p = [c.px ?? 960, c.py ?? 540, c.pz ?? 0]
    m = M.mul(m, M.T(p[0], p[1], p[2]))
    if (c.rz) m = M.mul(m, M.RZ(-c.rz))
    if (c.rx) m = M.mul(m, M.RX(-c.rx))
    if (c.ry) m = M.mul(m, M.RY(-c.ry))
    m = M.mul(m, M.T(-p[0], -p[1], -p[2]))
  }
  return m
}
function jac(m, x, y) {
  const a = M.project(m, x - 0.5, y)
  const b = M.project(m, x + 0.5, y)
  const c = M.project(m, x, y - 0.5)
  const d = M.project(m, x, y + 0.5)
  return { ex: [b.x - a.x, b.y - a.y], ey: [d.x - c.x, d.y - c.y] }
}
const scaleAt = (m, x, y) => {
  const j = jac(m, x, y)
  return Math.sqrt(Math.abs(j.ex[0] * j.ey[1] - j.ex[1] * j.ey[0]))
}
function sceneState(sc, t, skip = null) {
  const c = sc.camera.at(t)
  const g = film.camera.at(t)
  const V = M.mul(view(g), view(c))
  const [ox, oy] = sc.origin
  const zoom = (g.zoom ?? 1) * (c.zoom ?? 1)
  const pre = M.mul(M.zoomAt(zoom, ox, oy), M.mul(M.P(c.persp ?? sc.perspective, ox, oy), V))
  const fx = transFx(sc, t, skip)
  return { sc, t, cam: c, V, pre, base: fx.post ? M.mul(fx.post, pre) : pre, ...fx }
}
function winState(w, t, ss) {
  const c = w.cam.at(t)
  const s = c.w / w.aw
  let m = M.T(c.x, c.y, c.z)
  if (ss.swingY) m = M.mul(m, M.RY(ss.swingY))
  if (ss.swingX) m = M.mul(m, M.RX(ss.swingX))
  if (c.rx) m = M.mul(m, M.RX(c.rx))
  if (c.ry) m = M.mul(m, M.RY(c.ry))
  if (c.rz) m = M.mul(m, M.RZ(c.rz))
  m = M.mul(m, M.S(s, s, 1))
  m = M.mul(m, M.T(-w.aw / 2, -w.ah / 2))
  return { c, s, Mw: m, M: M.mul(ss.base, m) }
}
const findWin = id => film.windows.find(w => w.id === id)
// Screen point of a window's app point, ignoring transition `skip`.
function pointOf(spec, t, skip) {
  if (!spec) return null
  if (Array.isArray(spec) && typeof spec[0] === 'number') return { x: spec[0], y: spec[1] }
  const w = findWin(spec.win)
  if (!w) return null
  const ws = winState(w, t, sceneState(w.scene, t, skip))
  const [ax, ay] = spec.at || [w.aw / 2, w.ah / 2]
  return { ...M.project(ws.M, ax, ay), M: ws.M, ax, ay, w }
}
function zoomGeo(tr) {
  if (tr._geo) return tr._geo
  let P = pointOf(tr.target, tr.t0, tr) || { x: 960, y: 540 }
  let Z = tr.scale ?? 6
  if ((tr.match ?? true) && P.M) {
    const into = (tr.into && findWin(tr.into)) || tr.in?.windows[0]
    if (into) {
      const ws2 = winState(into, tr.t1, sceneState(into.scene, tr.t1, tr))
      const Q = M.project(ws2.M, P.ax, P.ay)
      const kk = scaleAt(P.M, P.ax, P.ay) / scaleAt(ws2.M, P.ax, P.ay)
      if (Math.abs(1 - kk) > 0.02) {
        P = { x: (P.x - kk * Q.x) / (1 - kk), y: (P.y - kk * Q.y) / (1 - kk) }
        Z = 1 / kk
      }
    }
  }
  tr._geo = { x: P.x, y: P.y, Z }
  return tr._geo
}
function transFx(sc, t, skip) {
  let post = null
  let swingX = 0
  let swingY = 0
  let opacity = 1
  let mask = null
  const add = m => (post = post ? M.mul(m, post) : m)
  for (const tr of sc.trans) {
    if (tr === skip) continue
    const role = tr.out === sc ? 'out' : 'in'
    if (tr.type === 'cut') {
      if (role === 'in' && tr.kick && t >= tr.at && t < tr.at + (tr.kickDur ?? 0.45)) add(M.zoomAt(1 + tr.kick * (1 - E.out(prog(t, tr.at, tr.at + (tr.kickDur ?? 0.45)))), 960, 540))
      continue
    }
    if (tr.type === 'dip' || t < tr.t0 || t >= tr.t1) continue
    const p = (t - tr.t0) / tr.dur
    const q = tr.ease(p)
    if (tr.type === 'whip') {
      const yAxis = tr.axis === 'y'
      const D = (tr.dist ?? 1.15) * (yAxis ? H : W)
      const off = role === 'out' ? -tr.dir * D * q : tr.dir * D * (1 - q)
      const tilt = tr.tilt ?? 8
      const sw = role === 'out' ? tr.dir * tilt * q : -tr.dir * tilt * (1 - q)
      add(yAxis ? M.T(0, off) : M.T(off, 0))
      if (yAxis) swingX -= sw
      else swingY += sw
    } else if (tr.type === 'zoom') {
      const g = zoomGeo(tr)
      const kz = role === 'out' ? g.Z ** q : g.Z ** (q - 1)
      add(M.zoomAt(kz, g.x, g.y))
      const [a0, a1] = tr.fadeOut || [0.5, 0.82]
      const [b0, b1] = tr.fadeIn || [0.3, 0.62]
      opacity *= role === 'out' ? 1 - smoothstep(a0, a1, p) : smoothstep(b0, b1, p)
    } else if (tr.type === 'dissolve') {
      opacity *= role === 'out' ? 1 - q : q
    } else if (tr.type === 'iris' && role === 'in') {
      const c = (tr._c ||= pointOf(tr.from, tr.t0, tr) || { x: 960, y: 540 })
      const R = Math.max(Math.hypot(c.x, c.y), Math.hypot(W - c.x, c.y), Math.hypot(c.x, H - c.y), Math.hypot(W - c.x, H - c.y)) + 8
      mask = { x: c.x, y: c.y, r: R * q, feather: tr.feather ?? 2, ring: tr.ring ?? 0.6, p }
      if (tr.grow) add(M.zoomAt(1 + tr.grow * (1 - q), c.x, c.y))
    }
  }
  return { post, swingX, swingY, opacity, mask }
}

/* ---------- Cursor (v1 logic) ---------- */
function cursorAt(sh, f) {
  const log = sh.cursor
  if (!log?.length) return null
  const at = i => log[clamp(i, 0, log.length - 1)]
  const c = at(f)
  let vis = 0
  for (let k = -6; k <= 6; k++) vis += at(f + k)[3]
  vis = clamp(vis / 13)
  let down = 0
  for (let k = -2; k <= 2; k++) down += at(f + k)[2] * (k === 0 ? 2 : 1)
  down /= 6
  let pressedAt = -1
  for (let i = Math.min(f, log.length - 1); i > 0 && f - i < sh.fps; i--)
    if (log[i][2] && !log[i - 1][2]) {
      pressedAt = i
      break
    }
  return { x: c[0], y: c[1], vis, down, chip: c[4], ripple: pressedAt < 0 ? -1 : (f - pressedAt) / sh.fps }
}

/* ---------- Evaluate a frame (pure: no DOM) ---------- */
const frameOf = (sh, sec) => clamp(Math.floor(sec * sh.fps + 0.5 + 1e-6), 0, sh.frames - 1)
function evaluate(t, opts = {}) {
  const out = { t, scenes: [], wins: [], byId: new Map() }
  const h = 0.5 / film.fps
  const exposure = film.shutter / film.fps
  for (const sc of film.scenes) {
    if (t < sc.vFrom || t >= sc.vTo) continue
    const ss = sceneState(sc, t)
    const entry = { sc, ss, wins: [] }
    out.scenes.push(entry)
    let ssA = null
    let ssB = null
    for (const w of sc.windows) {
      if (t < w.vFrom || t >= w.vTo) continue
      const sh = shots[w.shot]
      if (!sh) continue
      const ws = winState(w, t, ss)
      const c = ws.c
      const corners = [
        [0, 0],
        [w.aw, 0],
        [w.aw, w.ah],
        [0, w.ah],
      ].map(([x, y]) => M.project(ws.M, x, y))
      const behind = corners.some(p => p.w <= 0.01)
      const xs = corners.map(p => p.x)
      const ys = corners.map(p => p.y)
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
      const onScreen = !behind && box[2] > -60 && box[0] < W + 60 && box[3] > -60 && box[1] < H + 60
      const sec = w.time(t)
      const frame = frameOf(sh, sec)
      const ks = behind ? 0 : scaleAt(ws.M, w.aw / 2, w.ah / 2)
      const st = { w, sh, ws, c, corners, box, frame, sec, ks, o: c.o * ss.opacity, visible: onScreen && c.o > 0.001 && ss.opacity > 0.001 }
      // Reflection on the floor.
      if (c.reflect > 0.001 && !behind) {
        const fy = w.floor ?? sc.floor ?? M.apply(ws.Mw, w.aw / 2, w.ah)[1]
        const mirror = M.chain(M.T(0, fy), M.S(1, -1, 1), M.T(0, -fy))
        st.Mr = M.mul(ss.base, M.mul(mirror, ws.Mw))
        const rc = [
          [0, w.ah * 0.5],
          [w.aw, w.ah * 0.5],
          [w.aw, w.ah],
          [0, w.ah],
        ].map(([x, y]) => M.project(st.Mr, x, y))
        const ry = rc.map(p => p.y)
        st.reflectVisible = rc.every(p => p.w > 0.01) && Math.max(...ry) > -60 && Math.min(...ry) < H + 60 && c.o > 0.001
      }
      // Motion blur from on-screen velocity (camera keys, scene camera, transitions).
      // The blur follows the common motion of what is on screen: the mean
      // velocity of a grid of visible points. Pans and whips blur fully; zooms
      // and orbits about the frame (radial motion) mostly cancel out and stay
      // readable, since one directional blur cannot draw a radial one.
      st.sx = 0
      st.sy = 0
      st.speed = 0
      if (opts.mb !== false && st.visible) {
        ssA ||= sceneState(sc, t - h)
        ssB ||= sceneState(sc, t + h)
        const A = winState(w, t - h, ssA).M
        const Bm = winState(w, t + h, ssB).M
        let vx = 0
        let vy = 0
        let lx = 0
        let ly = 0
        let n = 0
        for (let i = 0; i <= 4; i++)
          for (let j = 0; j <= 4; j++) {
            const x = (w.aw * i) / 4
            const y = (w.ah * j) / 4
            const p = M.project(ws.M, x, y)
            if (p.w <= 0.01 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) continue
            const a = M.project(A, x, y)
            const b = M.project(Bm, x, y)
            vx += b.x - a.x
            vy += b.y - a.y
            lx += x
            ly += y
            n++
          }
        if (!n) {
          const a = M.project(A, w.aw / 2, w.ah / 2)
          const b = M.project(Bm, w.aw / 2, w.ah / 2)
          vx = b.x - a.x
          vy = b.y - a.y
          lx = w.aw / 2
          ly = w.ah / 2
          n = 1
        }
        const Lx = (vx / n / (2 * h)) * exposure
        const Ly = (vy / n / (2 * h)) * exposure
        const L = Math.hypot(Lx, Ly)
        st.speed = L
        if (L > film.mbMin && w.mb > 0) {
          const j = jac(ws.M, lx / n, ly / n)
          const det = j.ex[0] * j.ey[1] - j.ex[1] * j.ey[0]
          if (Math.abs(det) > 1e-9) {
            // Screen travel -> local px; a Gaussian with sigma = travel / 3 looks like a box shutter.
            const k = ((L - film.mbMin) / L) * 0.33 * w.mb
            st.sx = (Math.abs(Lx * j.ey[1] - Ly * j.ey[0]) / Math.abs(det)) * k
            st.sy = (Math.abs(Ly * j.ex[0] - Lx * j.ex[1]) / Math.abs(det)) * k
          }
        }
      }
      // Depth of field (screen px) in local px.
      if (c.blur > 0.01 && ks > 0) {
        const d = c.blur / ks
        st.sx = Math.hypot(st.sx, d)
        st.sy = Math.hypot(st.sy, d)
      }
      // Pointer.
      if (w.cursor && st.visible) {
        const cur = cursorAt(sh, frame)
        if (cur && cur.vis > 0.01) {
          const kc = scaleAt(ws.M, cur.x, cur.y)
          const cm = film.cursorMode
          const ref = cm.size ?? 1.04
          const comp = cm.constant === false ? 1 : clamp(ref / Math.max(kc, 1e-3), cm.min ?? 0.5, cm.max ?? 1.3)
          const small = smoothstep(cm.hideBelow ?? 0.28, (cm.hideBelow ?? 0.28) + 0.12, kc)
          const fast = cm.hideFast === false ? 1 : 1 - smoothstep(cm.fastFrom ?? 8, cm.fastTo ?? 22, st.speed)
          const p = M.project(ws.M, cur.x, cur.y)
          st.cursor = { ...cur, comp, alpha: cur.vis * small * fast, sx: p.x, sy: p.y, kc }
        }
      }
      entry.wins.push(st)
      out.wins.push(st)
      out.byId.set(w.id, st)
    }
    if (sc.zsort) {
      for (const st of entry.wins) st.depth = M.apply(M.mul(ss.V, st.ws.Mw), st.w.aw / 2, st.w.ah / 2)[2]
      entry.wins.sort((a, b) => a.depth - b.depth || a.w.order - b.w.order)
    } else entry.wins.sort((a, b) => a.w.order - b.w.order)
  }
  return out
}
// Background parallax: whips push the terrain sideways for good; scene cameras sway it.
function bgShift(t, scenes) {
  let x = 0
  let y = 0
  for (const tr of film.transitions) {
    if (tr.type !== 'whip' || t < tr.t0) continue
    const q = t >= tr.t1 ? 1 : tr.ease((t - tr.t0) / tr.dur)
    const D = (tr.dist ?? 1.15) * (tr.axis === 'y' ? H : W)
    if (tr.axis === 'y') y -= tr.dir * D * q
    else x -= tr.dir * D * q
  }
  const top = scenes.filter(s => s.sc.id !== '_root').at(-1)
  if (top) {
    const c = top.ss.cam
    x += -(c.x || 0) - (c.ry || 0) * 22
    y += -(c.y || 0) + (c.rx || 0) * 12
  }
  return [x * film.parallax, y * film.parallax]
}
const pulseAt = t => {
  let p = 0
  for (const u of film.pulses) if (t >= u.t) p = Math.max(p, u.amp * Math.exp(-(t - u.t) * u.decay))
  return p
}

/* ---------- Windows in the DOM ---------- */
const POINTER = `<svg viewBox="0 0 26 30" width="26" height="30"><path d="M3 2.2v21.6l5.6-5.2 3.6 8.3 3.7-1.6-3.6-8.1h7.7z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>`
const FILE = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2.7H6.8q-2 0-2 2v14.6q0 2 2 2h10.4q2 0 2-2V7.9ZM14 2.7v4q0 1.2 1.2 1.2h4M10 12.6l-2.3 2.2 2.3 2.2M14 12.6l2.3 2.2-2.3 2.2"/></svg>`
function dom(w) {
  if (w.dom) return w.dom
  const root = el('div', 'kw', w.scene.el)
  root.style.width = w.aw + 'px'
  root.style.height = w.ah + 'px'
  root.innerHTML = `<div class="halo"></div><div class="shadow"></div><div class="screen"><img class="base" alt=""><div class="dim"></div><div class="sheen"></div></div><div class="ripple"></div><div class="chip">${FILE}<span></span><small></small></div><div class="pointer">${POINTER}</div>`
  const q = s => root.querySelector(s)
  const d = { root, halo: q('.halo'), shadow: q('.shadow'), screen: q('.screen'), img: q('.base'), dim: q('.dim'), sheen: q('.sheen'), ripple: q('.ripple'), chip: q('.chip'), pointer: q('.pointer'), ovs: [] }
  d.filter = makeFilter(d.screen)
  for (const o of w.overlays) {
    const sh = shots[o.shot]
    if (!sh?.clip) continue
    const img = el('img', 'ov')
    img.alt = ''
    const c = sh.clip
    img.style.cssText = `left:${c.x}px;top:${c.y}px;width:${c.width}px;height:${c.height}px`
    d.dim.before(img)
    d.ovs.push({ o, sh, img })
  }
  // Floor reflection: the bottom of the window, mirrored, behind every window.
  const r = el('div', 'kr', null)
  r.style.width = w.aw + 'px'
  r.style.height = w.ah + 'px'
  r.innerHTML = `<div class="rs"><img alt=""></div>`
  w.scene.el.prepend(r)
  d.refl = r
  d.rs = r.firstChild
  d.rimg = r.querySelector('img')
  d.rfilter = makeFilter(d.rs)
  d.rimg.style.width = w.aw + 'px'
  d.rimg.style.height = w.ah + 'px'
  w.dom = d
  return d
}
// Smallest proxy (downscaled copy of the shot, see render.mjs) that still has
// at least `k` source pixels per device pixel, or 0 for the full frames.
const needOf = (st, k, dpr = DPR) => {
  const top = Math.hypot(st.corners[1].x - st.corners[0].x, st.corners[1].y - st.corners[0].y)
  const bot = Math.hypot(st.corners[2].x - st.corners[3].x, st.corners[2].y - st.corners[3].y)
  return Math.max(top, bot) * dpr * k
}
function proxyFor(sh, st, k = 1, levels = proxyLevels[sh.name], dpr = DPR) {
  if (!levels?.length) return 0
  const need = needOf(st, k, dpr)
  for (const lv of levels) if (lv >= need) return lv
  return 0
}
function applyWindow(st, z, waits) {
  const { w, sh, c } = st
  const d = dom(w)
  show(d.root, st.visible)
  show(d.refl, !!st.reflectVisible)
  if (!st.visible && !st.reflectVisible) return
  // Depth of field softens the picture anyway: a smaller proxy is enough.
  const soft = 1 / (1 + Math.max(0, c.blur) / 3)
  const level = proxyFor(sh, st, soft)
  const url = frameUrl(w.shot, st.frame, level)
  if (st.visible) {
    css(d.root, 'transform', M.css(st.ws.M))
    css(d.root, 'opacity', String(st.o))
    css(d.root, 'zIndex', String(20 + z))
    setImg(d.img, url, waits)
    // Warm the next frame while this one is captured.
    decode(frameUrl(w.shot, Math.min(sh.frames - 1, st.frame + 1), level))
    const r = c.radius + 'px'
    css(d.screen, 'borderRadius', r)
    css(d.shadow, 'borderRadius', r)
    css(d.shadow, 'opacity', String(clamp(c.shadow, 0, 1.5)))
    show(d.shadow, c.shadow > 0.001)
    css(d.halo, 'opacity', String(c.halo))
    show(d.halo, c.halo > 0.001)
    css(d.dim, 'opacity', String(c.dim))
    show(d.dim, c.dim > 0.001)
    const sp = c.sheen
    show(d.sheen, sp > 0.001 && sp < 0.999)
    if (sp > 0.001 && sp < 0.999) css(d.sheen, 'transform', `translateX(${mix(-130, 130, sp).toFixed(3)}%)`)
    d.filter.set(st.sx, st.sy, [w.aw, w.ah])
    // Macro overlays: sharper pixels for a clip rect once the base is upscaled.
    for (const ov of d.ovs) {
      const fo = st.frame - ov.sh.start + (ov.o.offset ?? 0)
      const need = (st.ks * DPR) / sh.dpr
      const a = ov.o.always ? 1 : smoothstep(ov.o.fade?.[0] ?? 0.85, ov.o.fade?.[1] ?? 1.05, need)
      const on = fo >= 0 && fo < ov.sh.frames && a > 0.002
      show(ov.img, on)
      if (!on) continue
      css(ov.img, 'opacity', String(a))
      css(ov.img, 'outline', DEBUG_MACRO ? '2px solid rgba(255,60,60,.9)' : 'none')
      setImg(ov.img, frameUrl(ov.sh.name, fo, 0), waits)
    }
    drawCursor(d, st)
  }
  if (st.reflectVisible) {
    css(d.refl, 'transform', M.css(st.Mr))
    css(d.refl, 'opacity', String(clamp(c.reflect) * st.o))
    css(d.rs, 'borderRadius', c.radius + 'px')
    // The reflection is faint and soft: half the resolution of the window is plenty.
    setImg(d.rimg, st.visible ? frameUrl(w.shot, st.frame, proxyFor(sh, st, 0.5 * soft)) : url, waits)
    d.rfilter.set(Math.max(st.sx, 1.2), Math.max(st.sy, 1.2), [w.aw, w.ah])
  }
}
function drawCursor(d, st) {
  const cur = st.cursor
  if (!cur || cur.alpha <= 0.01) {
    css(d.pointer, 'opacity', '0')
    css(d.ripple, 'opacity', '0')
    css(d.chip, 'opacity', '0')
    return
  }
  const k = cur.comp
  css(d.pointer, 'opacity', String(cur.alpha))
  css(d.pointer, 'transform', `translate(${(cur.x - 3).toFixed(2)}px, ${(cur.y - 2).toFixed(2)}px) scale(${(k * (1 - 0.14 * cur.down)).toFixed(4)})`)
  if (cur.ripple >= 0 && cur.ripple < 0.55) {
    const p = E.out(cur.ripple / 0.55)
    css(d.ripple, 'opacity', String((1 - p) * 0.9 * cur.alpha))
    css(d.ripple, 'transform', `translate(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px) scale(${((0.2 + p * 0.9) * k).toFixed(4)})`)
  } else css(d.ripple, 'opacity', '0')
  if (cur.chip) {
    if (d.chipText !== cur.chip) {
      d.chipText = cur.chip
      d.chip.querySelector('span').textContent = cur.chip
      d.chip.querySelector('small').textContent = st.w.chip.note ?? ''
    }
    css(d.chip, 'opacity', String(cur.alpha))
    css(d.chip, 'transform', `translate(${(cur.x + 18 * k).toFixed(2)}px, ${(cur.y + 20 * k).toFixed(2)}px) rotate(-3deg) scale(${k.toFixed(4)})`)
  } else css(d.chip, 'opacity', '0')
}

/* ---------- Text context ---------- */
let current = null
const textCtx = {
  text: textLayer,
  fx: fxSvg,
  filter: node => {
    const f = makeFilter(node)
    return { id: f.id, set: (sx, sy) => f.set(sx, sy) }
  },
  // Screen point of app point (ax, ay) in window `id` this frame, or null.
  project(id, ax, ay) {
    const st = current?.byId.get(id)
    if (!st || !st.visible) return null
    const p = M.project(st.ws.M, ax, ay)
    return { x: p.x, y: p.y, ok: p.w > 0.01 && st.o > 0.05 && p.x > -40 && p.x < W + 40 && p.y > -40 && p.y < H + 40 }
  },
}

/* ---------- Render ---------- */
const irisRing = document.createElementNS(NS, 'circle')
irisRing.setAttribute('fill', 'none')
irisRing.setAttribute('stroke', '#f2f2f2')
irisRing.setAttribute('stroke-width', '1.5')
fxSvg.append(irisRing)
async function render(t) {
  const st = evaluate(t)
  current = st
  const waits = []
  // Background.
  const pulse = pulseAt(t)
  const tp = film.terrain.at(t)
  const [sxp, syp] = bgShift(t, st.scenes)
  const [sxa] = bgShift(t - 0.5 / film.fps, st.scenes)
  const [sxb] = bgShift(t + 0.5 / film.fps, st.scenes)
  const bgv = Math.abs(sxb - sxa) * film.fps * (film.shutter / film.fps) * 0.33
  bgBlur.setAttribute('stdDeviation', `${bgv.toFixed(2)} 0`)
  bgr.draw(t, { ...tp, shift: (tp.shift ?? 0) + sxp, shiftY: (tp.shiftY ?? 0) + syp }, pulse * (tp.pulse ?? 1), film.glow(t) * (1 + film.glowPulse * pulse), film.grain, clamp(film.vignette(t) * (1 - 0.25 * pulse)), bgv)
  // Scenes and windows.
  const live = new Set(st.scenes.map(s => s.sc))
  let ring = null
  for (const sc of film.scenes) {
    const on = live.has(sc)
    show(sc.el, on)
    if (!on) for (const w of sc.windows) w.dom && (show(w.dom.root, false), show(w.dom.refl, false))
  }
  for (const entry of st.scenes) {
    const { sc, ss } = entry
    css(sc.el, 'opacity', ss.opacity < 0.999 ? String(ss.opacity) : '')
    if (ss.mask) {
      const m = ss.mask
      const g = `radial-gradient(circle at ${m.x.toFixed(2)}px ${m.y.toFixed(2)}px, #000 ${Math.max(0, m.r - m.feather).toFixed(2)}px, transparent ${m.r.toFixed(2)}px)`
      css(sc.el, 'webkitMaskImage', g)
      css(sc.el, 'maskImage', g)
      if (m.ring > 0) ring = m
    } else {
      css(sc.el, 'webkitMaskImage', '')
      css(sc.el, 'maskImage', '')
    }
    const seen = new Set()
    entry.wins.forEach((ws, i) => {
      seen.add(ws.w)
      applyWindow(ws, i, waits)
    })
    for (const w of sc.windows) if (!seen.has(w) && w.dom) (show(w.dom.root, false), show(w.dom.refl, false))
  }
  if (ring) {
    irisRing.setAttribute('cx', ring.x.toFixed(2))
    irisRing.setAttribute('cy', ring.y.toFixed(2))
    irisRing.setAttribute('r', ring.r.toFixed(2))
    irisRing.setAttribute('opacity', (ring.ring * (1 - smoothstep(0.6, 1, ring.p))).toFixed(3))
  } else irisRing.setAttribute('opacity', '0')
  // Type and callouts.
  for (const tx of film.texts) {
    const on = t >= tx.span[0] && t < tx.span[1]
    if (on !== tx.shown) {
      tx.shown = on
      for (const n of tx.inst.nodes) n.style.display = on ? '' : 'none'
    }
    if (on) tx.inst.draw(t, st)
  }
  // Flash and black.
  let fl = 0
  for (const f of film.flashes) if (t >= f.at) fl = Math.max(fl, Math.exp(-(t - f.at) * f.decay) * f.amp * prog(t, f.at, f.at + f.attack))
  css(flashEl, 'opacity', String(fl))
  let bk = 0
  let color = '#000'
  for (const b of film.blacks) {
    if (t < b.from || t >= b.to) continue
    let o
    if (b.dip) o = E.smooth(1 - Math.abs(2 * prog(t, b.from, b.to) - 1))
    else {
      o = 1
      if (b.fadeIn) o = Math.min(o, E.smooth(prog(t, b.from, b.from + b.fadeIn)))
      if (b.fadeOut) o = Math.min(o, 1 - E.smooth(prog(t, b.to - b.fadeOut, b.to)))
    }
    if (o > bk) {
      bk = o
      color = b.color || '#000'
    }
  }
  css(fadeEl, 'opacity', String(bk))
  css(fadeEl, 'background', color)
  if (debugEl) drawDebug(t, st)
  await Promise.all(waits)
}

/* ---------- Sound events ---------- */
function score() {
  const fps = film.fps
  const ev = []
  const r3 = v => Math.round(v * 1000) / 1000
  const r2 = v => Math.round(v * 100) / 100
  const panOf = x => r2(clamp(((x / W) * 2 - 1) * 0.8, -1, 1))
  for (const w of film.windows) {
    const sh = shots[w.shot]
    if (!sh || w.sfx === false) continue
    const marks = [...sh.presses.map(f => ({ f, type: 'click' })), ...sh.keys.map(([f, key]) => ({ f, type: 'key', key }))]
    if (!marks.length) continue
    let prev = null
    for (let n = Math.ceil(w.vFrom * fps); n < w.vTo * fps; n++) {
      const t = n / fps
      const sec = w.time(t)
      if (prev != null && sec > prev) {
        for (const m of marks) {
          const ms = (m.f - 0.5) / sh.fps
          if (ms > prev && ms <= sec) {
            const te = t - 1 / fps + ((ms - prev) / (sec - prev)) / fps
            const s = evaluate(te, { mb: false }).byId.get(w.id)
            if (!s || !s.visible || s.o < 0.3) continue
            if (m.type === 'click') {
              const cur = s.cursor
              // Only presses you can see: pointer shown, window big enough, not whipping past.
              if (!cur || cur.alpha < 0.4) continue
              ev.push({ t: r3(te), type: 'click', gain: r2(clamp(0.45 + 0.55 * cur.kc, 0.4, 1) * (w.spec.gain ?? 1)), pan: panOf(cur.sx) })
            } else {
              const cx = (s.box[0] + s.box[2]) / 2
              ev.push({ t: r3(te), type: 'key', gain: r2(0.6 * (w.spec.gain ?? 1)), pan: panOf(cx) })
            }
          }
        }
      }
      prev = sec
    }
  }
  for (const tr of film.transitions) {
    if (tr.sfx === false) continue
    if (tr.sfx && typeof tr.sfx === 'object') {
      ev.push({ t: r3(tr.t0), ...tr.sfx })
      continue
    }
    if (tr.type === 'whip') ev.push({ t: r3(tr.t0), type: 'whoosh', dur: r3(tr.dur), gain: 0.8, pan: 0, dir: tr.dir })
    if (tr.type === 'zoom') ev.push({ t: r3(tr.t0), type: 'whoosh', dur: r3(tr.dur), gain: 0.9, pan: 0, dir: 0 })
    if (tr.type === 'iris') ev.push({ t: r3(tr.t0), type: 'swipe', dur: r3(Math.min(0.45, tr.dur)), gain: 0.7, pan: 0 })
  }
  for (const tx of film.texts) {
    const s = tx.spec
    if (s.sfx) for (const e of [].concat(s.sfx)) ev.push(typeof e === 'string' ? { t: r3(s.from), type: e } : { t: r3(s.from), ...e })
    if (tx.type === 'slot' && s._ticks) for (const t of s._ticks()) ev.push({ t: r3(t), type: 'tick', gain: s.tickGain ?? 0.5 })
  }
  for (const e of film.sfx) ev.push({ ...e, t: r3(e.t ?? e.at ?? e.from) })
  ev.sort((a, b) => a.t - b.t)
  const keep = []
  const lastOf = {}
  for (const e of ev) {
    delete e.at
    delete e.from
    delete e.to
    if (e.type === 'sfx') continue
    const l = lastOf[e.type]
    if (l && e.t - l.t < 0.03) {
      l.gain = Math.max(l.gain ?? 1, e.gain ?? 1)
      continue
    }
    lastOf[e.type] = e
    keep.push(e)
  }
  return { bpm: film.bpm, duration: film.duration, song: film.song, sfx: keep }
}

/* ---------- Debug overlay ---------- */
function barBeat(t) {
  const b = Math.floor(t / film.barLen + 1e-9)
  const beat = Math.floor((t - b * film.barLen) / film.beat + 1e-9)
  const sub = Math.floor(((t - b * film.barLen - beat * film.beat) / film.beat) * 4 + 1e-9)
  return `${b + 1}.${beat + 1}.${sub + 1}`
}
function sectionAt(t) {
  const bar = Math.floor(t / film.barLen + 1e-9) + 1
  let s = ''
  for (const x of film.song) if (x.bar <= bar) s = x.section
  return s
}
let debugTags = []
function drawDebug(t, st) {
  const lines = [`t ${t.toFixed(3)} s   f ${Math.round(t * film.fps)}   bar ${barBeat(t)}   ${sectionAt(t)}`]
  lines.push('scenes  ' + st.scenes.map(s => s.sc.id + (s.ss.opacity < 0.999 ? ` (${s.ss.opacity.toFixed(2)})` : '')).join('  '))
  lines.push('windows ' + st.wins.filter(s => s.visible).map(s => `${s.w.id}:${s.frame}${s.sx + s.sy > 0.3 ? ` mb ${s.sx.toFixed(1)},${s.sy.toFixed(1)}` : ''}`).join('  '))
  const tx = film.texts.filter(x => t >= x.span[0] && t < x.span[1]).map(x => x.type + (x.spec.id ? ':' + x.spec.id : ''))
  if (tx.length) lines.push('items   ' + tx.join('  '))
  const tr = film.transitions.filter(x => t >= x.t0 && t < Math.max(x.t1, x.t0 + 0.001)).map(x => `${x.type} ${((t - x.t0) / (x.dur || 1)).toFixed(2)}`)
  if (tr.length) lines.push('trans   ' + tr.join('  '))
  debugEl.innerHTML = `<pre>${esc(lines.join('\n'))}</pre>`
  debugTags.forEach(n => n.remove())
  debugTags = st.wins
    .filter(s => s.visible)
    .map(s => {
      const n = el('div', 'ktag', debugEl, esc(s.w.id))
      n.style.left = px((s.box[0] + s.box[2]) / 2)
      n.style.top = px(Math.max(8, s.box[1] + 8))
      return n
    })
}

/* ---------- Interactive preview (?debug without &render) ---------- */
function interactive() {
  const fit = () => {
    const k = Math.min(innerWidth / W, (innerHeight - 44) / H)
    stage.style.transform = `scale(${k})`
    stage.style.transformOrigin = '0 0'
  }
  fit()
  addEventListener('resize', fit)
  document.body.classList.add('kinteractive')
  const bar = el('div', 'kscrub', document.body, `<button>Play</button><input type="range" min="0" step="any"><span></span>`)
  const [btn, range, label] = bar.children
  range.max = film.duration
  let t = Number(params.get('t') || 0)
  let playing = false
  let busy = false
  const go = async v => {
    t = clamp(v, 0, film.duration - 1 / film.fps)
    range.value = t
    label.textContent = `${t.toFixed(2)} s · ${barBeat(t)}`
    if (busy) return
    busy = true
    await render(t)
    busy = false
  }
  range.oninput = () => go(Number(range.value))
  btn.onclick = () => {
    playing = !playing
    btn.textContent = playing ? 'Pause' : 'Play'
    let last = performance.now()
    const loop = now => {
      if (!playing) return
      go(t + (now - last) / 1000)
      last = now
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }
  addEventListener('keydown', e => {
    if (e.key === ' ') btn.onclick()
    const step = e.shiftKey ? film.beat : 1 / film.fps
    if (e.key === 'ArrowRight') go(t + step)
    if (e.key === 'ArrowLeft') go(t - step)
  })
  go(t)
}

/* ---------- Boot ---------- */
async function boot() {
  await document.fonts.load('600 62px Geist')
  await document.fonts.load('400 19px Plex')
  await loadShots()
  const name = (params.get('timeline') || 'film').replace(/[^\w-]/g, '')
  const mod = await import(`./${name}.js`)
  const tl = typeof mod.default === 'function' ? await mod.default(helpers(mod)) : mod.default
  build(mod, tl)
  window.film = {
    ready: true,
    name,
    fps: film.fps,
    duration: film.duration,
    bpm: film.bpm,
    marks: film.marks,
    audioFade: film.audioFade,
    shots: Object.keys(shots),
    render,
    score,
    evaluate: t => {
      const s = evaluate(t, { mb: false })
      return s.wins.map(w => ({ id: w.w.id, shot: w.w.shot, frame: w.frame, visible: w.visible, box: w.box, ks: w.ks }))
    },
    // Frames per shot that would use each candidate proxy width over [from, to):
    // {shot: {width: frames}}. render.mjs makes the proxies that pay off.
    plan(levels = [720, 1440], dpr = DPR, from = 0, to = film.duration) {
      const use = {}
      const sorted = [...levels].sort((a, b) => a - b)
      for (let n = Math.ceil(from * film.fps); n < to * film.fps; n += 2)
        for (const s of evaluate(n / film.fps, { mb: false }).wins) {
          if (!s.visible) continue
          const soft = 1 / (1 + Math.max(0, s.c.blur) / 3)
          const u = (use[s.w.shot] ||= {})
          const a = proxyFor(s.sh, s, soft, sorted, dpr)
          if (a) u[a] = (u[a] || 0) + 2
          if (s.reflectVisible) {
            const b = proxyFor(s.sh, s, 0.5 * soft, sorted, dpr)
            if (b) u[b] = (u[b] || 0) + 2
          }
        }
      return use
    },
  }
  if (INTERACTIVE) interactive()
}
boot().catch(e => {
  console.error(e)
  window.film = { error: String(e?.stack || e) }
})
