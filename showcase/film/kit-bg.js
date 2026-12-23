// Film kit background: one canvas holding the base colour, the brand terrain,
// the top glow, the vignette and the static grain plate. Drawing them into a
// single layer saves the compositor three full-screen blends per frame, and
// the canvas is only redrawn when one of its inputs changes.
// See kit.js for the API documentation.
import { W, H, mix, noise1, rng, css } from './kit-core.js'

const DPR = window.devicePixelRatio || 1

export function makeBackground(stage) {
  const bg = document.createElement('canvas')
  bg.id = 'bg'
  bg.width = Math.round(W * DPR)
  bg.height = Math.round(H * DPR)
  stage.append(bg)
  const g = bg.getContext('2d', { alpha: false })
  // The grain is a fixed plate: one grain cell per CSS px keeps its look the
  // same at every --scale. Animated grain is banned (every frame would become
  // noise to the encoder).
  const plate = document.createElement('canvas')
  plate.width = W
  plate.height = H
  {
    const ctx = plate.getContext('2d')
    const rnd = rng(99)
    const img = ctx.createImageData(W, H)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rnd() ** 3 * 46
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }

  /* Terrain: v1's ridge lines. `p` = {a, lift, amp, speed, shift, shiftY, halo}. */
  function terrain(t, p, pulse) {
    const alpha = p.a ?? 0
    if (alpha <= 0.002) return
    const rows = 44
    const cols = 180
    const top = H * (0.46 + (p.lift ?? 0)) + (p.shiftY ?? 0) * 0.25
    const depth = H * 0.5
    const ts = t * (p.speed ?? 1)
    const shift = p.shift ?? 0
    for (let r = 0; r < rows; r++) {
      const z = r / (rows - 1)
      const y = top + depth * z ** 1.25
      const width = W * (0.54 + 0.8 * z)
      const x0 = (W - width) / 2
      const amp = (26 + 120 * z) * (1 + pulse * 0.35) * (p.amp ?? 1)
      // Parallax: near rows slide further than far rows when the camera moves.
      const du = (shift * (0.35 + 0.65 * z)) / width
      const pts = []
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const env = Math.exp(-(((u - 0.5) / 0.2) ** 2)) * 0.95 + 0.05
        const un = u - du
        const n = 0.6 * noise1(un * 8 + ts * 0.22 + r * 0.61, r) + 0.4 * noise1(un * 21 - ts * 0.31 + r * 1.3, r + 50)
        const v = env * n ** 2.4 * 1.7
        pts.push([x0 + u * width, y - amp * v])
      }
      g.beginPath()
      g.moveTo(pts[0][0], pts[0][1])
      for (const [x, py] of pts) g.lineTo(x, py)
      g.lineTo(x0 + width, H + 4)
      g.lineTo(x0, H + 4)
      g.closePath()
      g.fillStyle = '#0a0a0a'
      g.fill()
      g.beginPath()
      g.moveTo(pts[0][0], pts[0][1])
      for (const [x, py] of pts) g.lineTo(x, py)
      const light = (0.05 + 0.62 * z ** 1.6) * (1 + pulse * 0.9)
      g.strokeStyle = `rgba(242,242,242,${Math.min(1, light * alpha)})`
      g.lineWidth = 0.7 + 1.1 * z
      g.stroke()
    }
    const fog = g.createLinearGradient(0, top - 140, 0, top + 120)
    fog.addColorStop(0, 'rgba(10,10,10,1)')
    fog.addColorStop(1, 'rgba(10,10,10,0)')
    g.fillStyle = fog
    g.fillRect(0, top - 200, W, 320)
    const halo = p.halo
    if (halo && halo.a > 0.002) {
      g.save()
      g.translate(W / 2, halo.y)
      g.scale(1, halo.ry / halo.rx)
      const k = g.createRadialGradient(0, 0, 0, 0, 0, halo.rx)
      k.addColorStop(0, `rgba(10,10,10,${0.95 * halo.a})`)
      k.addColorStop(0.5, `rgba(10,10,10,${0.8 * halo.a})`)
      k.addColorStop(1, 'rgba(10,10,10,0)')
      g.fillStyle = k
      g.fillRect(-halo.rx, -halo.rx, halo.rx * 2, halo.rx * 2)
      g.restore()
    }
  }
  // The v1 glow: an ellipse of soft light at the top centre (1700 x 900 box).
  function glow(o) {
    if (o <= 0.002) return
    g.save()
    g.translate(960, 30)
    g.scale(1, 450 / 850)
    const k = g.createRadialGradient(0, 0, 0, 0, 0, 850)
    k.addColorStop(0, 'rgba(255,255,255,0.075)')
    k.addColorStop(1, 'rgba(255,255,255,0)')
    g.globalAlpha = Math.min(1, o)
    g.fillStyle = k
    g.fillRect(-850, -850, 1700, 1700)
    g.restore()
  }
  // Lens-style darkening of the corners: ellipse 72% x 70% of the frame at (50%, 46%).
  function vignette(v) {
    if (v <= 0.002) return
    const rx = 0.72 * W
    const ry = 0.7 * H
    g.save()
    g.translate(W / 2, 0.46 * H)
    g.scale(1, ry / rx)
    const k = g.createRadialGradient(0, 0, 0, 0, 0, rx)
    k.addColorStop(0, 'rgba(0,0,0,0)')
    k.addColorStop(0.52, 'rgba(0,0,0,0)')
    k.addColorStop(0.82, `rgba(0,0,0,${0.55 * v})`)
    k.addColorStop(1, `rgba(0,0,0,${0.92 * v})`)
    g.fillStyle = k
    g.fillRect(-rx * 2, -rx * 2, rx * 4, rx * 4)
    g.restore()
  }

  let last = ''
  return {
    bg,
    draw(t, p, pulse, glowOpacity, grainOpacity, vig, blurX) {
      // Skip redrawing identical frames (the canvas only depends on these).
      const key = JSON.stringify([p.a > 0.002 ? +t.toFixed(5) : 0, p, +pulse.toFixed(5), +glowOpacity.toFixed(4), grainOpacity, +vig.toFixed(4)])
      if (key !== last) {
        last = key
        g.setTransform(DPR, 0, 0, DPR, 0, 0)
        g.globalCompositeOperation = 'source-over'
        g.globalAlpha = 1
        g.fillStyle = '#0a0a0a'
        g.fillRect(0, 0, W, H)
        terrain(t, p, pulse)
        glow(glowOpacity)
        vignette(vig)
        if (grainOpacity > 0.002) {
          g.globalCompositeOperation = 'screen'
          g.globalAlpha = grainOpacity
          g.imageSmoothingEnabled = false
          g.drawImage(plate, 0, 0, W, H)
          g.imageSmoothingEnabled = true
          g.globalCompositeOperation = 'source-over'
          g.globalAlpha = 1
        }
      }
      css(bg, 'filter', blurX > 0.4 ? `url(#kmb-bg)` : 'none')
    },
  }
}

export const mixHalo = (a, b, k) => ({ y: mix(a.y, b.y, k), rx: mix(a.rx, b.rx, k), ry: mix(a.ry, b.ry, k), a: mix(a.a, b.a, k) })
