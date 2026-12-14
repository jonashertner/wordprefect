import { serve } from './live-server.mjs'
import { readFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const bundled = typeof PACKAGED !== 'undefined' && PACKAGED
const args = process.argv.slice(2)
const config = args[0] === '--config'
if (config) args.shift()
if (
  args.length &&
  (args.length !== 2 || args[0] !== '--port' || !/^\d{1,5}$/.test(args[1]) || Number(args[1]) > 65535)
)
  throw Error('Usage: node wordprefect-live.mjs [--config] [--port 4317]')
const port = Number(args[1] ?? 4317)
const launcher = fileURLToPath(
  new URL(bundled ? './wordprefect-mcp.mjs' : './dist/wordprefect-mcp.mjs', import.meta.url),
)
await access(launcher)
const settings = {
  mcpServers: {
    wordprefect: { command: process.execPath, args: [launcher, '--live', '--port', String(port)] },
  },
}
if (config) {
  if (!port) throw Error('Choose a fixed port for the MCP configuration.')
  console.log(JSON.stringify(settings, null, 2))
} else {
  const source = await readFile(
    new URL(bundled ? './WordPrefect.html' : './dist/WordPrefect.html', import.meta.url),
    'utf8',
  )
  // Permit one local WebSocket origin in the hosted copy. The file edition remains offline.
  const html = source
    .replace(
      '<head>',
      () =>
        '<head><meta name="local-setup" content="' +
        Buffer.from(JSON.stringify(settings)).toString('base64') +
        '">',
    )
    .replace('<html lang="en">', '<html lang="en" data-live="true">')
    .replace("connect-src 'none'", 'connect-src ws://127.0.0.1:__WORDPREFECT_PORT__/editor')
  const app = await serve({ html, port })
  console.log('Open Word Prefect at http://127.0.0.1:' + app.port + '/')
  console.log('Choose Connect AI to pair one client at a time. Press Ctrl+C to close the local server.')
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, async () => {
      await app.close()
      process.exit(0)
    })
}
