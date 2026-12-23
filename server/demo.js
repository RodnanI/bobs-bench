// `npm run demo`: a separate bench filled with sample results, so every
// chart has something to show. It never touches your real data folder.
import { db, tx, now } from './db.js'
import { runSync, catalog } from './catalog/index.js'
import { storeArtifact } from './artifacts.js'
import { requestThumb } from './thumbs.js'

const WANTED = ['GPT-6.3 Astra', 'Claude Fable 5.2', 'Gemini 4 Neon', 'Claude Opus 5.5', 'GPT-6.2 Sol', 'Gemini Helium', 'Kimi K3.1 Pro', 'GLM-5.3', 'Claude Sonnet 5.5', 'GPT-6.1 Terra']

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const page = (title, body, bg = '#0f1117') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:${bg};color:#eee;font-family:system-ui,sans-serif;overflow:hidden}canvas{display:block}</style></head><body>${body}</body></html>`

// Small stand-ins for real outputs. Higher quality draws more detail.
const templates = {
  '3D': (q, r, hue) =>
    page(
      'Solar system',
      `<canvas id="c"></canvas><script>const c=document.getElementById('c'),x=c.getContext('2d');function z(){c.width=innerWidth;c.height=innerHeight}z();onresize=z;const P=[${Array.from({ length: 3 + Math.round(q * 5) }, (_, i) => `[${40 + i * 38},${(0.9 + r() * 0.8) / (i + 1)},${3 + r() * 9},${Math.round(hue + i * 37) % 360}]`).join(',')}];const S=Array.from({length:${80 + Math.round(q * 240)}},()=>[Math.random(),Math.random(),Math.random()*1.4]);function f(t){x.fillStyle='#05060a';x.fillRect(0,0,c.width,c.height);for(const s of S){x.fillStyle='rgba(255,255,255,'+(.3+s[2]/2)+')';x.fillRect(s[0]*c.width,s[1]*c.height,s[2],s[2])}const cx=c.width/2,cy=c.height/2;const g=x.createRadialGradient(cx,cy,0,cx,cy,60);g.addColorStop(0,'#fff6c4');g.addColorStop(.4,'#ffb52e');g.addColorStop(1,'rgba(255,120,0,0)');x.fillStyle=g;x.beginPath();x.arc(cx,cy,60,0,7);x.fill();for(const p of P){x.strokeStyle='rgba(255,255,255,.12)';x.beginPath();x.ellipse(cx,cy,p[0]*1.6,p[0]*.62,0,0,7);x.stroke();const a=t/1000*p[1];x.fillStyle='hsl('+p[3]+',70%,60%)';x.beginPath();x.arc(cx+Math.cos(a)*p[0]*1.6,cy+Math.sin(a)*p[0]*.62,p[2],0,7);x.fill()}requestAnimationFrame(f)}requestAnimationFrame(f)</script>`,
      '#05060a'
    ),
  Physics: (q, r, hue) =>
    page(
      'Heptagon',
      `<canvas id="c"></canvas><script>
const c=document.getElementById('c'),x=c.getContext('2d');let W,H;function z(){W=c.width=innerWidth;H=c.height=innerHeight}z();onresize=z;
const N=${8 + Math.round(q * 12)},E=${(0.55 + q * 0.3).toFixed(2)},B=[];let seed=${Math.floor(r() * 1e6)};const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
for(let i=0;i<N;i++){const a=rnd()*6.28,d=rnd()*.45;B.push({x:Math.cos(a)*d,y:Math.sin(a)*d-.1,vx:(rnd()-.5)*.02,vy:(rnd()-.5)*.02,s:0,w:0,n:i+1,h:(${hue}+i*${Math.round(9 + q * 9)})%360})}
let A=0;const O=${(0.004 + q * 0.004).toFixed(4)},r0=.075;
function step(){A+=O;for(const b of B){b.vy+=.00045;b.x+=b.vx;b.y+=b.vy;b.s+=b.w}
for(let i=0;i<N;i++)for(let j=i+1;j<N;j++){const p=B[i],k=B[j],dx=k.x-p.x,dy=k.y-p.y,d=Math.hypot(dx,dy)||1e-6;if(d<2*r0){const nx=dx/d,ny=dy/d,o=(2*r0-d)/2;p.x-=nx*o;p.y-=ny*o;k.x+=nx*o;k.y+=ny*o;const rv=(k.vx-p.vx)*nx+(k.vy-p.vy)*ny;if(rv<0){const m=-(1+E)*rv/2;p.vx-=m*nx;p.vy-=m*ny;k.vx+=m*nx;k.vy+=m*ny}}}
for(const b of B)for(let e=0;e<7;e++){const a1=A+e*6.2832/7,a2=A+(e+1)*6.2832/7,x1=Math.cos(a1),y1=Math.sin(a1),x2=Math.cos(a2),y2=Math.sin(a2);let nx=-(x1+x2)/2,ny=-(y1+y2)/2;const L=Math.hypot(nx,ny);nx/=L;ny/=L;const dist=(b.x-x1)*nx+(b.y-y1)*ny;if(dist<r0){b.x+=(r0-dist)*nx;b.y+=(r0-dist)*ny;const wx=-O*b.y,wy=O*b.x,rvx=b.vx-wx,rvy=b.vy-wy,vn=rvx*nx+rvy*ny;if(vn<0){const tx=-ny,ty=nx,vt=rvx*tx+rvy*ty;b.vx=wx+(-vn*E)*nx+vt*.97*tx;b.vy=wy+(-vn*E)*ny+vt*.97*ty;b.w=vt*3}}}}
function f(){step();const R=Math.min(W,H)*.42,cx=W/2,cy=H/2;x.fillStyle='hsl(${hue},18%,7%)';x.fillRect(0,0,W,H);x.lineWidth=Math.max(2,R*.012);x.strokeStyle='hsl(${hue},20%,88%)';x.beginPath();for(let i=0;i<=7;i++){const t=A+i*6.2832/7;x.lineTo(cx+R*Math.cos(t),cy+R*Math.sin(t))}x.stroke();
for(const b of B){const px=cx+b.x*R,py=cy+b.y*R,rr=r0*R;x.fillStyle='hsl('+b.h+',72%,60%)';x.beginPath();x.arc(px,py,rr,0,6.2832);x.fill();x.save();x.translate(px,py);x.rotate(b.s);x.fillStyle='#111';x.font='600 '+Math.round(rr*.9)+'px system-ui';x.textAlign='center';x.textBaseline='middle';x.fillText(b.n,0,0);x.restore()}requestAnimationFrame(f)}requestAnimationFrame(f)
</script>`
    ),
  SVG: (q, r, hue) =>
    page(
      'Pelican',
      `<svg viewBox="0 0 400 300" style="width:100%;height:100%"><rect width="400" height="300" fill="hsl(${hue},55%,88%)"/><g stroke="#333" stroke-width="4" fill="none"><circle cx="120" cy="220" r="${34 + q * 8}"/><circle cx="280" cy="220" r="${34 + q * 8}"/><path d="M120 220 L190 220 L240 150 L280 220 M190 220 L170 150 L250 150"/></g><g><ellipse cx="200" cy="120" rx="${46 + q * 10}" ry="30" fill="#fafafa" stroke="#444" stroke-width="3"/><circle cx="235" cy="80" r="18" fill="#fafafa" stroke="#444" stroke-width="3"/><path d="M250 80 L330 ${90 + r() * 20} L250 92 Z" fill="#f0a030" stroke="#a0601a" stroke-width="2"/><circle cx="240" cy="76" r="3" fill="#222"/></g>${q > 0.6 ? '<path d="M0 270 Q100 250 200 270 T400 270" stroke="#6a9" stroke-width="6" fill="none"/>' : ''}</svg>`,
      '#fff'
    ),
  Game: (q, r, hue) =>
    page(
      'Tetris',
      `<canvas id="c"></canvas><script>const c=document.getElementById('c'),x=c.getContext('2d');function z(){c.width=innerWidth;c.height=innerHeight}z();onresize=z;const W=10,H=20,g=[];for(let i=0;i<H;i++)g.push(Array.from({length:W},()=>i>H-${4 + Math.round(q * 6)}&&Math.random()<.7?Math.floor(Math.random()*7)+1:0));const C=['','#00e5ff','#ffd400','#b44cff','#28d26b','#ff4757','#2f7bff','#ff9f1a'];function f(){const s=Math.min(c.width/22,c.height/22),ox=(c.width-W*s)/2,oy=(c.height-H*s)/2;x.fillStyle='hsl(${hue},25%,9%)';x.fillRect(0,0,c.width,c.height);x.fillStyle='#000';x.fillRect(ox,oy,W*s,H*s);for(let i=0;i<H;i++)for(let j=0;j<W;j++){if(!g[i][j])continue;x.fillStyle=C[g[i][j]];x.fillRect(ox+j*s+1,oy+i*s+1,s-2,s-2)}x.fillStyle='#fff';x.font='bold 22px system-ui';x.fillText('SCORE ${Math.round(q * 12000)}',ox+W*s+20,oy+30);requestAnimationFrame(f)}f()</script>`
    ),
  Design: (q, r, hue) => {
    // A landing page whose ambition grows with quality: layout, art, cards.
    const serif = r() < 0.6
    const warm = `hsl(${hue},38%,12%)`
    const deep = `hsl(${(hue + 24) % 360},42%,7%)`
    const accent = `hsl(${(hue + 18) % 360},62%,66%)`
    const cream = `hsl(${(hue + 30) % 360},45%,90%)`
    const title = serif ? 'Georgia,"Times New Roman",serif' : 'system-ui,sans-serif'
    const coffees = [
      ['Huila', 'Colombia', 'Panela, red apple, cocoa', 19],
      ['Yirga', 'Ethiopia', 'Jasmine, bergamot, peach', 22],
      ['Ember', 'House blend', 'Dark chocolate, toffee', 17],
    ]
    const art = `<div style="position:relative;width:300px;height:380px;flex:none">
        <div style="position:absolute;inset:40px 30px 0;border-radius:18px 18px 26px 26px;background:linear-gradient(160deg,${accent},hsl(${hue},45%,38%));box-shadow:0 40px 80px -20px #000a"></div>
        <div style="position:absolute;left:30px;right:30px;top:20px;height:44px;border-radius:12px;background:hsl(${hue},40%,24%)"></div>
        <div style="position:absolute;left:66px;right:66px;top:150px;padding:18px 0;border-radius:10px;background:${cream};text-align:center;font:600 22px ${title};color:${warm}">Ember &amp; Oak<div style="font:500 11px system-ui;letter-spacing:.2em;margin-top:6px;text-transform:uppercase;opacity:.7">Medium roast</div></div>
      </div>`
    const cards = coffees
      .map(
        ([name, origin, notes, price]) => `<div style="flex:1;padding:22px;border-radius:16px;background:#ffffff0d;border:1px solid #ffffff14">
          <div style="font:600 20px ${title};color:${cream}">${name}</div><div style="font-size:13px;color:${accent};margin:4px 0 10px">${origin}</div>
          <div style="font-size:14px;color:#ffffffb0;line-height:1.5">${notes}</div><div style="margin-top:16px;font-weight:600;color:${cream}">€${price}</div></div>`
      )
      .join('')
    return page(
      'Ember & Oak',
      `<div style="height:100%;display:flex;flex-direction:column;background:radial-gradient(120% 90% at 80% 10%,${warm},${deep});padding:28px 56px;box-sizing:border-box;gap:${q > 0.6 ? 34 : 60}px">
        <nav style="display:flex;align-items:center;gap:28px;font-size:14px;color:#ffffffb8"><b style="font:700 19px ${title};color:${cream};margin-right:auto">Ember &amp; Oak</b><span>Coffees</span><span>Subscriptions</span><span>Our story</span>${q > 0.4 ? `<span style="padding:9px 18px;border-radius:30px;border:1px solid ${accent};color:${cream}">Shop</span>` : ''}</nav>
        <section style="display:flex;align-items:center;gap:40px;flex:1;min-height:0">
          <div style="flex:1"><p style="letter-spacing:.28em;text-transform:uppercase;color:${accent};font-size:12px;margin:0 0 18px">Small batch · Roasted on oak</p>
          <h1 style="font:${serif ? 400 : 700} ${Math.round(52 + q * 26)}px/1.02 ${title};margin:0;color:${cream};letter-spacing:${serif ? '-.01em' : '-.04em'}">Roasted slowly,<br>over oak embers.</h1>
          <p style="color:#ffffffb0;font-size:17px;line-height:1.6;max-width:430px;margin:22px 0 0">Seasonal coffees from farms we visit every year, roasted in small batches in Leith.</p>
          ${q > 0.5 ? `<div style="display:flex;gap:12px;margin-top:30px"><span style="padding:14px 26px;border-radius:40px;background:${cream};color:${warm};font-weight:600">Shop the roasts</span><span style="padding:14px 26px;border-radius:40px;border:1px solid #ffffff38;color:${cream}">Start a subscription</span></div>` : ''}</div>
          ${q > 0.45 ? art : ''}
        </section>
        ${q > 0.65 ? `<section style="display:flex;gap:16px">${cards}</section>` : ''}
      </div>`,
      deep
    )
  },
  Audio: (q, r, hue) =>
    page(
      'Visualiser',
      `<canvas id="c"></canvas><script>const c=document.getElementById('c'),x=c.getContext('2d');function z(){c.width=innerWidth;c.height=innerHeight}z();onresize=z;function f(t){x.fillStyle='rgba(8,8,16,.35)';x.fillRect(0,0,c.width,c.height);const n=${24 + Math.round(q * 72)},w=c.width/n;for(let i=0;i<n;i++){const v=(Math.sin(t/400+i*.4)+Math.sin(t/230+i*.13)+2)/4;x.fillStyle='hsl('+((${hue}+i*3)%360)+',80%,'+(40+v*30)+'%)';x.fillRect(i*w+2,c.height*(1-v*.8),w-4,c.height*v*.8)}requestAnimationFrame(f)}requestAnimationFrame(f)</script>`,
      '#080810'
    ),
  Data: (q, r, hue) =>
    page(
      'Dashboard',
      `<div style="padding:28px;font-family:system-ui;background:#f5f6f8;height:100%;box-sizing:border-box;color:#1d2330"><h2 style="margin:0 0 18px">Store analytics</h2><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px">${['Revenue', 'Orders', 'Customers', 'Refunds']
        .map((k, i) => `<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 1px 3px #0001"><div style="color:#778;font-size:13px">${k}</div><div style="font-size:26px;font-weight:700;margin-top:6px">${Math.round(r() * 90 + 10)}${i ? 'k' : 'k €'}</div></div>`)
        .join('')}</div><svg viewBox="0 0 600 200" style="width:100%;height:46%;margin-top:18px;background:#fff;border-radius:12px"><polyline fill="none" stroke="hsl(${hue},70%,50%)" stroke-width="3" points="${Array.from({ length: 12 }, (_, i) => `${20 + i * 50},${170 - (40 + r() * 100 * q)}`).join(' ')}"/></svg></div>`,
      '#f5f6f8'
    ),
}

export async function seedDemo() {
  if (db.prepare('SELECT COUNT(*) AS n FROM runs').get().n) return false
  console.log('  Demo: fetching the model catalog…')
  await runSync('demo')
  const { list } = catalog()
  const releases = WANTED.map(name => list.find(r => r.name === name)).filter(Boolean)
  const picks = releases.length >= 4 ? releases : list.filter(r => r.summary.intelligence != null).slice(0, 8)
  const insertModel = db.prepare(
    `INSERT INTO models (name, creator, release_date, release_key, aa_slug, arena_name, default_reasoning, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
  )
  const models = tx(() =>
    picks.map(r => {
      const best = r.variants.find(v => v.id === r.summary.bestVariant)
      const id = Number(
        insertModel.run(r.name, r.creator || '', r.releaseDate, r.key, r.aaSlug, r.arena.webdev?.[0]?.name || r.arena.text?.[0]?.name || null, best?.effort || 'high', now(), now()).lastInsertRowid
      )
      return { id, r, skill: (r.summary.intelligence ?? 40) / 62 }
    })
  )
  const prompts = db.prepare('SELECT * FROM prompts WHERE deleted_at IS NULL').all()
  const random = rng(42)
  const interfaces = ['API', 'ChatGPT', 'Claude.ai', 'AI Studio', 'Cursor', 'Arena']
  const insertRun = db.prepare(
    `INSERT INTO runs (prompt_id, prompt_revision, model_id, reasoning, interface, duration_s, cost_usd, tokens_in, tokens_out, attempts, score, status, notes, starred, run_at, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
  )
  let count = 0
  for (const p of prompts) {
    for (const m of models) {
      if (random() < 0.22) continue
      const released = m.r.releaseDate ? Date.parse(m.r.releaseDate) : Date.now() - 120 * 86400000
      const when = Math.min(Date.now() - 3600000, released + random() * 40 * 86400000)
      const q = Math.max(0.05, Math.min(1, m.skill * (0.72 + random() * 0.45)))
      const score = Math.round(Math.min(10, Math.max(1, q * 10 + (random() - 0.5) * 2)) * 2) / 2
      const effort = m.r.variants.find(v => v.effort)?.effort || 'high'
      const duration = Math.round(40 + random() * 600 * (effort === 'max' ? 1.6 : 1))
      const tokensOut = Math.round(6000 + random() * 50000)
      const cost = Math.round(((m.r.summary.priceOut ?? 10) * tokensOut) / 1e6 * 1000) / 1000
      const status = score < 3 ? 'failed' : score < 5 ? 'partial' : 'ok'
      const at = new Date(when).toISOString()
      const id = Number(
        insertRun.run(p.id, m.id, effort, interfaces[Math.floor(random() * interfaces.length)], duration, cost, Math.round(400 + random() * 900), tokensOut, score, status, score >= 9 ? 'Best one so far.' : '', score >= 9.5 ? 1 : 0, at, at, at).lastInsertRowid
      )
      const make = templates[p.category] || templates.Design
      const a = storeArtifact(id, Buffer.from(make(q, random, Math.floor(random() * 360))), `${m.r.name.toLowerCase().replace(/\W+/g, '-')}-${p.title.toLowerCase().replace(/\W+/g, '-')}.html`, 'text/html')
      requestThumb(a.id)
      count++
    }
  }
  console.log(`  Demo: added ${models.length} models and ${count} sample results.`)
  return true
}
