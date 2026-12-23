// One set of timings for CSS, the Web Animations API and canvas tweens
// (ported from Ply's core). `pace` scales every duration; `still` disables motion.
import { root, $$, clamp, smooth, loadData } from './util.js'

export { smooth }
export const motion = { pace: 1, still: false }
export const prefs = { pace: 1, motion: 'system', compact: false, labels: true, ...loadData('settings', {}) }

const osMotion = matchMedia('(prefers-reduced-motion: reduce)')
const styles = getComputedStyle(root)
const token = (k, fallback) => styles.getPropertyValue(k).trim() || fallback
export const curves = {
  ease: token('--ease', 'cubic-bezier(0.2, 0.74, 0.19, 1)'),
  easeBoth: token('--inout', 'cubic-bezier(0.54, 0.015, 0.2, 1)'),
  easeSnap: token('--spring', 'cubic-bezier(0.18, 0.72, 0.2, 1.075)'),
}
const referenceDuration = 340
const defaultDuration = parseFloat(token('--duration', '340')) || referenceDuration

export function applyPrefs() {
  motion.still = prefs.motion === 'reduced' || (prefs.motion === 'system' && osMotion.matches)
  motion.pace = motion.still ? 0 : (defaultDuration / referenceDuration) * (Number(prefs.pace) || 1)
  root.style.setProperty('--pace', motion.pace)
  root.dataset.still = motion.still
  root.dataset.compact = !!prefs.compact
  if (motion.still)
    document.getAnimations().forEach(a => {
      try {
        a.finish()
      } catch {}
    })
}
osMotion.addEventListener?.('change', applyPrefs)

const moving = new WeakMap()
export const movingOf = el => moving.get(el)

/* Web Animations with one channel per purpose, so a new move replaces an older one. */
export function move(el, frames, ms = 230, curve = curves.ease, delay = 0, channel = 'move') {
  if (!el) return
  const channels = moving.get(el) || {}
  channels[channel]?.cancel()
  if (motion.still || !el.animate) return
  const hold = Number(frames.at(-1)?.opacity) === 0
  const a = el.animate(frames, {
    duration: ms * motion.pace,
    easing: curve,
    delay: delay * motion.pace,
    fill: hold ? 'both' : 'backwards',
  })
  channels[channel] = a
  moving.set(el, channels)
  a.onfinish = () => {
    if (!hold && channels[channel] === a) delete channels[channel]
  }
  return a
}

export function enter(el, ms = 200, offset = 8, delay = 0) {
  return move(
    el,
    [
      { transform: `translateY(${offset}px)`, opacity: 0.15 },
      { transform: 'none', opacity: 1 },
    ],
    ms,
    curves.ease,
    delay
  )
}

export function positionMap(scope, selector = '[data-keyed]') {
  return new Map($$(selector, scope).map(el => [el.dataset.keyed, el.getBoundingClientRect()]))
}

/* FLIP: items slide from where they were; new items wipe in from the left. */
export function reorder(scope, previous, ms = 300, selector = '[data-keyed]') {
  if (motion.still || !previous) return
  const nodes = $$(selector, scope)
  for (const n of nodes) moving.get(n)?.reorder?.cancel()
  const poses = nodes.map(el => [el, el.getBoundingClientRect()])
  const off = r => r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight
  for (const [el, to] of poses) {
    if (!to.width || !to.height) continue
    const old = previous.get(el.dataset.keyed)
    if (!old?.width || !old.height || off(old)) {
      if (!off(to))
        move(
          el,
          [
            { clipPath: 'inset(0 100% 0 0 round 6px)', opacity: 0.25 },
            { clipPath: 'inset(-6px -6px -6px -6px round 0px)', opacity: 1 },
          ],
          ms * 0.87,
          curves.ease,
          0,
          'reorder'
        )
      continue
    }
    const x = old.left - to.left
    const y = old.top - to.top
    if (Math.abs(x) + Math.abs(y) > 0.08)
      move(el, [{ translate: `${x}px ${y}px` }, { translate: 'none' }], ms, curves.ease, 0, 'reorder')
  }
}

/* A frame loop for canvas and number tweens: one active job per channel object. */
export function timed(channel, ms, update, done, curve = smooth) {
  cancelAnimationFrame(channel.id)
  const start = performance.now()
  const go = t => {
    const k = motion.still || !ms ? 1 : clamp((t - start) / (ms * motion.pace || 1))
    update(curve(k))
    if (k < 1) channel.id = requestAnimationFrame(go)
    else {
      channel.id = 0
      done?.()
    }
  }
  go(start)
}
export const slow = t => smooth(1 - (1 - t) ** 1.42)

applyPrefs()
