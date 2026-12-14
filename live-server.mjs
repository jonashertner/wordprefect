// A loopback relay. Document ownership, authorisation and transaction checks
// stay in the tab. The relay records only pairings and in-flight request IDs.
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'

const host = '127.0.0.1'
const minute = 60_000
const MiB = 1024 * 1024
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const label = (x, max = 128) =>
  typeof x === 'string' &&
  x.length <= max &&
  !!x.trim() &&
  !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(x)

function send(ws, payload) {
  if (ws.readyState !== WebSocket.OPEN) return
  // A stalled peer must not accumulate an unlimited copy of a draft.
  if (ws.bufferedAmount > 16 * MiB) return ws.terminate()
  ws.send(JSON.stringify(payload))
}

function fail(ws, error = 'Invalid live request.') {
  send(ws, { type: 'error', error })
}

function receive(ws, limit, dispatch) {
  ws.on('error', () => ws.terminate())
  ws.on('message', (raw, binary) => {
    if (ws.readyState !== WebSocket.OPEN) return
    if (binary || raw.length > limit) return ws.close(binary ? 1003 : 1009)
    try {
      const msg = JSON.parse(raw.toString())
      if (!object(msg)) return fail(ws)
      dispatch(msg)
    } catch {
      // Never echo data from malformed messages.
      fail(ws)
    }
  })
}

export async function serve({ html, port = 4317 }) {
  if (typeof html !== 'string' || !Number.isInteger(port) || port < 0 || port > 65535)
    throw Error('Expected editor HTML and a valid local port.')
  const invitations = new Map()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 9 * MiB, perMessageDeflate: false })

  function attachEditor(ws) {
    const editor = { ws, agents: new Map() }
    function cancel() {
      if (!editor.code) return
      invitations.delete(editor.code)
      editor.code = undefined
      clearTimeout(editor.timer)
    }
    ws.once('close', () => {
      cancel()
      for (const { socket } of editor.agents.values()) socket.close(1000, 'Editor disconnected')
      editor.agents.clear()
    })
    receive(ws, 9 * MiB, (msg) => {
      switch (msg.type) {
        case 'invite': {
          const { inviteId } = msg
          if (inviteId !== undefined && !label(inviteId, 64)) return fail(ws)
          cancel()
          editor.code = randomBytes(24).toString('base64url')
          const expires = Date.now() + 5 * minute
          invitations.set(editor.code, { editor, cancel, expires, inviteId })
          editor.timer = setTimeout(cancel, 5 * minute).unref()
          return send(ws, { type: 'invite', code: editor.code, expires, inviteId })
        }
        case 'cancel':
          return cancel()
        case 'revoke':
          return editor.agents.get(msg.id)?.detach()
        case 'response': {
          const agent = editor.agents.get(msg.id)
          // The requesting socket may already have gone away. A late reply
          // cannot be routed to another tab or a newly paired agent.
          if (!agent) return
          const hasResult = Object.hasOwn(msg, 'result')
          const hasError = typeof msg.error === 'string'
          if (hasResult === hasError || !agent.pending.delete(msg.rid)) return fail(ws)
          return send(agent.socket, {
            type: 'response',
            id: msg.id,
            rid: msg.rid,
            ...(hasError ? { error: msg.error } : { result: msg.result }),
          })
        }
        case 'changed':
          if (!label(msg.revision, 256) && !Number.isSafeInteger(msg.revision)) return fail(ws)
          for (const { socket } of editor.agents.values())
            send(socket, { type: 'changed', revision: msg.revision })
          return
        default:
          fail(ws)
      }
    })
  }

  function attachAgent(socket) {
    const id = randomUUID()
    const pending = new Set()
    let editor
    const timeout = setTimeout(() => socket.close(1008, 'Pairing timed out'), 5 * minute).unref()
    function detach() {
      clearTimeout(timeout)
      if (editor?.agents.delete(id)) send(editor.ws, { type: 'left', id })
      pending.clear()
      editor = undefined
      if (socket.readyState === WebSocket.OPEN) socket.close(1000, 'Pairing ended')
    }
    socket.once('close', detach)
    receive(socket, 4 * MiB, (msg) => {
      if (!editor) {
        if (msg.type !== 'join') return fail(socket, 'Pair with an editor first.')
        if (!label(msg.name, 96) || !label(msg.code, 64)) return fail(socket)
        const invite = invitations.get(msg.code)
        if (!invite || invite.expires <= Date.now() || invite.editor.ws.readyState !== WebSocket.OPEN)
          return fail(socket, 'Invalid or expired invitation.')
        if (invite.editor.agents.size >= 32) return fail(socket, 'Editor connection limit reached.')
        // Consume synchronously before notifying either peer.
        invite.cancel()
        clearTimeout(timeout)
        editor = invite.editor
        editor.agents.set(id, { socket, pending, detach })
        send(editor.ws, { type: 'joined', id, name: msg.name.trim(), inviteId: invite.inviteId })
        return send(socket, { type: 'joined', id })
      }
      if (
        msg.type !== 'request' ||
        !label(msg.rid) ||
        !label(msg.method) ||
        !object(msg.params) ||
        pending.has(msg.rid)
      )
        return fail(socket)
      if (editor.ws.readyState !== WebSocket.OPEN) return detach()
      if (pending.size >= 32)
        return send(socket, { type: 'response', id, rid: msg.rid, error: 'Too many outstanding requests.' })
      pending.add(msg.rid)
      send(editor.ws, { type: 'request', id, rid: msg.rid, method: msg.method, params: msg.params })
    })
  }

  let authority
  function validHeaders(req, mode) {
    const headers = req.headersDistinct
    if (req.method !== 'GET' || headers.host?.length !== 1 || headers.host[0] !== authority) return false
    if (!headers.origin) return mode !== 'editor'
    return mode !== 'agent' && headers.origin.length === 1 && headers.origin[0] === 'http://' + authority
  }

  const http = createServer((req, res) => {
    if (!validHeaders(req, 'page')) return res.writeHead(403).end()
    if (req.url !== '/') return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    res.end(html.replace('__WORDPREFECT_PORT__', String(port)))
  })
  http.on('upgrade', (req, socket, head) => {
    const mode = req.url === '/editor' ? 'editor' : req.url === '/agent' ? 'agent' : null
    if (!mode || !validHeaders(req, mode) || wss.clients.size >= 128) {
      socket.once('error', () => socket.destroy())
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    }
    wss.handleUpgrade(req, socket, head, mode === 'editor' ? attachEditor : attachAgent)
  })
  http.listen({ host, port })
  await once(http, 'listening')
  port = http.address().port
  authority = host + ':' + port
  let closing
  async function close() {
    if (!closing) {
      closing = Promise.all([
        new Promise((resolve) => http.close(resolve)),
        new Promise((resolve) => wss.close(resolve)),
      ])
      http.closeAllConnections()
      for (const peer of wss.clients) peer.terminate()
    }
    await closing
  }
  return { port, close }
}
