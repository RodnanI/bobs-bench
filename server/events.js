// Server-sent events keep every open tab in step: sync progress, new
// thumbnails and edits made in another window.
const clients = new Set()

export function subscribe(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  res.write('retry: 3000\n\n')
  // The tab passes its own id, so its edits are not echoed back to it.
  const asked = new URL(req.url, 'http://x').searchParams.get('client')
  const id = asked && /^[a-z0-9]{4,20}$/.test(asked) ? asked : Math.random().toString(36).slice(2)
  const client = { res, id }
  clients.add(client)
  req.on('close', () => clients.delete(client))
  return client.id
}

export function broadcast(type, data = {}, except = null) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of clients) {
    if (client.id === except) continue
    try {
      client.res.write(payload)
    } catch {
      clients.delete(client)
    }
  }
}

setInterval(() => {
  for (const client of clients) {
    try {
      client.res.write(': ping\n\n')
    } catch {
      clients.delete(client)
    }
  }
}, 25000).unref()
