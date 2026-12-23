// Result cards and their thumbnails: a rendered screenshot when Chrome is
// available, otherwise a scaled live preview that only loads when visible.
import { $, $$, esc } from './util.js'
import { move, curves, motion } from './motion.js'
import { icon } from './icons.js'
import { tip, menu, rowItem, toast } from './ui.js'
import { store, primary, thumbUrl, artifactUrl, saveRun, removeRun } from './store.js'
import { fmtScore, fmtDuration, effortLabel, fmtDay } from './format.js'
import { SANDBOX, openResult } from './viewer.js'
import { workspace } from './shell.js'

/* Clicks on any card inside `scope`. Previous and next in the viewer follow
   the cards in the order they are drawn; ids() is the fallback when none are. */
export function wireCards(scope, ids) {
  const order = () => {
    const drawn = [...new Set($$('.bb-card[data-run]', scope).map(c => +c.dataset.run))]
    return drawn.length ? drawn : ids?.() || []
  }
  const open = (id, card) => openResult(id, order(), { from: $('.fl-art', card) })
  scope.addEventListener('click', async e => {
    const card = e.target.closest('.bb-card[data-run]')
    if (!card || !scope.contains(card)) return
    const id = +card.dataset.run
    const run = store.runs.get(id)
    if (!run) return
    const action = e.target.closest('[data-card]')?.dataset.card
    if (action === 'star') {
      e.stopPropagation()
      const on = !run.starred
      markStarred(card, on)
      try {
        await saveRun(id, { starred: on })
      } catch (err) {
        markStarred(card, !on)
        toast(err.message)
      }
      return
    }
    if (action === 'more') {
      e.stopPropagation()
      const a = primary(run)
      menu(e.target.closest('[data-card]'), [
        rowItem('eye', 'Open', () => open(id, card)),
        ...(a ? [rowItem('expand', 'Open in a new tab', () => window.open(artifactUrl(a), '_blank', 'noopener'))] : []),
        rowItem('notes', 'Go to prompt', () => workspace('prompts', run.promptId)),
        rowItem('cube', 'Go to model', () => workspace('models', run.modelId)),
        rowItem('compare', 'Compare with others', () => workspace('compare', run.promptId)),
        null,
        rowItem('trash', 'Delete', async () => {
          const undo = await removeRun(id)
          toast('Result deleted', 'Undo', undo, 6000)
        }, { danger: true }),
      ], { align: 'right' })
      return
    }
    open(id, card)
  })
  scope.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.bb-card[data-run]')) {
      e.preventDefault()
      open(+e.target.dataset.run, e.target)
    }
  })
}

/* Favourite state shown in place before the save returns. */
function markStarred(card, on) {
  card.classList.toggle('is-starred', on)
  const button = $('[data-card=star]', card)
  if (button) {
    button.classList.toggle('starred', on)
    const label = on ? 'Remove from favourites' : 'Favourite'
    button.setAttribute('aria-label', label)
    button.dataset.tip = label
  }
  const title = $('.bb-card-title', card)
  const star = $('.bb-star', card)
  if (on && !star && title) title.insertAdjacentHTML('beforeend', starMark)
  if (!on) star?.remove()
}
const starMark = `<span class="bb-star" aria-hidden="true">${icon('star', 12, 1.6)}</span>`

export function thumbHtml(run, { live = true } = {}) {
  const a = primary(run)
  if (!a) return `<div class="fl-paper">${icon('alert', 18)}<span>No file</span></div>`
  if (a.mime.startsWith('image/')) return `<img src="${artifactUrl(a)}" alt="" loading="lazy" draggable="false">`
  if (a.mime.startsWith('video/')) return `<video src="${artifactUrl(a)}#t=0.5" muted playsinline preload="metadata"></video>`
  if (a.mime !== 'text/html') return `<div class="fl-paper">${icon('file', 18)}<span class="clip">${esc(a.filename)}</span></div>`
  const url = thumbUrl(a)
  if (url) return `<img src="${url}" alt="" loading="lazy" draggable="false">`
  // While the thumbnail renders, the page itself runs in the card; the
  // picture fades in over it when it is ready (swapThumb).
  if (!live) return `<div class="fl-paper">${icon('codefile', 18)}<span>HTML</span></div>`
  return `<div class="bb-live" data-src="${artifactUrl(a)}"></div>`
}

/* A new thumbnail takes over a card's picture without a flash: it decodes
   first, then fades in over the live preview, which goes once it is covered.
   `html` is the new first child of the card's .fl-art. */
export function swapThumb(art, html) {
  const box = document.createElement('div')
  box.innerHTML = html
  const next = box.firstElementChild
  const prev = art?.firstElementChild
  if (!next || !art) return
  // Still rendering: the live preview already on the card keeps running.
  if (prev?.matches('.bb-live') && next.matches('.bb-live') && prev.dataset.src === next.dataset.src) return
  const covered = prev?.matches('.bb-live, .bb-shimmer') && next.matches('img') && !motion.still
  if (!covered) {
    if (prev) prev.replaceWith(next)
    else art.prepend(next)
    wakeLive(art)
    return
  }
  if (art.querySelector(':scope > .bb-thumb-in')) art.querySelector(':scope > .bb-thumb-in').remove()
  next.loading = 'eager'
  next.classList.add('bb-thumb-in')
  prev.after(next)
  let shown = false
  const show = () => {
    if (shown || !next.isConnected) return
    shown = true
    const fade = move(next, [{ opacity: 0 }, { opacity: 1 }], 420, curves.ease, 0, 'thumb')
    next.style.opacity = '1'
    const done = () => {
      next.classList.remove('bb-thumb-in')
      next.style.opacity = ''
      if (prev.isConnected) prev.remove()
    }
    if (fade) fade.finished.then(done, done)
    else done()
  }
  if (next.decode) next.decode().then(show, show)
  else next.addEventListener('load', show, { once: true })
  // A picture that never decodes still replaces the preview.
  setTimeout(show, 3000)
}

/* Live previews load once they scroll into view and stay scaled to their card.
   A page fades in once it has loaded, so the card never flashes white. */
const visible = new IntersectionObserver(
  entries => {
    for (const e of entries) {
      const box = e.target
      if (e.isIntersecting && !box.firstElementChild) {
        box.innerHTML = `<iframe sandbox="${SANDBOX}" tabindex="-1" aria-hidden="true" src="${box.dataset.src}" loading="lazy"></iframe>`
        const frame = box.firstElementChild
        frame.addEventListener('load', () => frame.classList.add('ready'), { once: true })
        setTimeout(() => frame.classList.add('ready'), 2500)
        sizer.observe(box)
      }
    }
  },
  { rootMargin: '200px' }
)
const sizer = new ResizeObserver(entries => {
  for (const e of entries) e.target.style.setProperty('--s', e.contentRect.width / 1280)
})
export function wakeLive(scope) {
  for (const box of $$('.bb-live', scope)) {
    if (box.dataset.watched) continue
    box.dataset.watched = '1'
    visible.observe(box)
  }
}

const STATUS = { partial: 'Partly works', failed: 'Failed' }

export function resultCard(run, { showPrompt = true, showModel = true, rank } = {}) {
  const m = store.models.get(run.modelId)
  const p = store.prompts.get(run.promptId)
  const title = showModel ? m?.name || 'Unknown model' : p?.title || 'Prompt'
  const sub = [showModel && showPrompt ? p?.title : null, run.reasoning ? effortLabel(run.reasoning) : null, run.durationS != null ? fmtDuration(run.durationS) : null]
    .filter(Boolean)
    .join(' · ')
  const status = STATUS[run.status] || ''
  const label = [
    title,
    showModel && showPrompt ? p?.title : null,
    run.score == null ? 'not rated' : 'score ' + fmtScore(run.score),
    status ? status.toLowerCase() : null,
    run.starred ? 'favourite' : null,
  ]
    .filter(Boolean)
    .join(', ')
  return `<div class="fl-item fl-object bb-card ${run.status !== 'ok' ? 'bb-' + run.status : ''} ${run.starred ? 'is-starred' : ''}" data-run="${run.id}" data-keyed="run-${run.id}" tabindex="0" role="button" aria-label="${esc(label)}">
    <div class="fl-art">${thumbHtml(run)}${rank ? `<span class="bb-rank tnum ${rank === 1 ? 'first' : ''}" aria-hidden="true">${rank}</span>` : ''}${status ? `<span class="bb-pill glass bb-status" aria-hidden="true">${status}</span>` : ''}</div>
    <span class="bb-card-title"><span class="fl-name clip">${esc(title)}</span>${run.starred ? starMark : ''}</span><span class="fl-size bb-score ${run.score == null ? 'unrated' : ''}">${run.score == null ? 'Rate' : fmtScore(run.score)}</span>
    <span class="bb-card-sub clip">${esc(sub || fmtDay(run.runAt))}</span>
    <button type="button" class="fl-fav ${run.starred ? 'starred' : ''}" data-card="star" ${tip(run.starred ? 'Remove from favourites' : 'Favourite')}>${icon('star', 15)}</button>
    <button type="button" class="fl-more" data-card="more" ${tip('More')}>${icon('more', 15)}</button>
  </div>`
}
