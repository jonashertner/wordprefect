import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
const file = (p) => readFile(p, 'utf8')
const common = { bundle: true, write: false, minify: true, legalComments: 'none', target: 'es2022' }
// Static TrueType faces for reproducible print metrics and searchable PDFs.
const pdfFonts = {}
const families = {
  '': 'tinos',
  arimo: 'arimo',
  cousine: 'cousine',
  source: 'source-serif-4',
  inter: 'inter-tight',
}
for (const [prefix, family] of Object.entries(families)) {
  const dir = 'node_modules/@fontsource/' + family + '/files/'
  const files = await readdir(dir)
  for (const [style, weight, slant] of [
    ['Regular', 400, 'normal'],
    ['Bold', 700, 'normal'],
    ['Italic', 400, 'italic'],
    ['BoldItalic', 700, 'italic'],
  ]) {
    const face = prefix ? prefix + style : style[0].toLowerCase() + style.slice(1)
    const subsets = ['latin', 'latin-ext', 'vietnamese', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext']
    const paths = subsets
      .map((subset) => family + '-' + subset + '-' + weight + '-' + slant + '.woff')
      .filter((p) => files.includes(p))
    if (!paths.length) throw Error('No font ' + face)
    pdfFonts[face] = await Promise.all(paths.map(async (p) => (await readFile(dir + p)).toString('base64')))
  }
}
const app = await build({
  ...common,
  entryPoints: ['src/app.js'],
  metafile: true,
  define: { WORDPREFECT_FONTS: JSON.stringify(pdfFonts) },
})
const styleEntry = {
  stdin: {
    contents:
      '@import "./src/style.css"; @import "./src/workspace.css"; @import "./src/pages.css"; @import "./src/connect.css"; @import "./src/negotiation.css"; @import "./src/context.css"; @import "./src/editor.css";',
    resolveDir: process.cwd(),
    loader: 'css',
  },
}
const css = await build({ ...common, ...styleEntry, loader: { '.woff2': 'dataurl' } })
async function credits(bundle, extra = []) {
  const pkgs = new Set(
    Object.keys(bundle.metafile.inputs)
      .map((path) => path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1])
      .filter(Boolean),
  )
  const notices = []
  for (const name of [...pkgs, ...extra]) {
    const dir = 'node_modules/' + name + '/'
    const lic = (await readdir(dir)).find((p) => /^licen[cs]e(\.\w+)?$/i.test(p))
    const pkg = JSON.parse(await file(dir + 'package.json'))
    if (lic) notices.push(name + ' ' + pkg.version + '\n' + (await file(dir + lic)))
    else throw Error('Missing licence for ' + name)
  }
  return notices
}
const notices = await credits(app, [
  '@fontsource-variable/inter-tight',
  '@fontsource/ibm-plex-mono',
  ...Object.values(families).map((family) => '@fontsource/' + family),
  '@fontsource-variable/source-serif-4',
])
notices.push('wpd-codec, adapted reader\n' + (await file('vendor/wpd-codec/LICENSE')))
const script = app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const integrity = createHash('sha256').update(script).digest('base64')
const html = (await file('src/shell.html'))
  .replace('__INTEGRITY__', integrity)
  .replace('/*style*/', () => css.outputFiles[0].text)
  .replace('/*app*/', () => script)
  .replace(
    '<!--licences-->',
    () =>
      '<template id="notices">' +
      notices.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template>',
  )
await mkdir('dist', { recursive: true })
await writeFile('dist/WordPrefect.html', html)
console.log('Built standalone dist/WordPrefect.html (' + Math.round(Buffer.byteLength(html) / 1024) + ' KiB)')
async function buildCommand(entry, output, define = {}) {
  const agent = await build({
    ...common,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    metafile: true,
    entryPoints: [entry],
    define,
    banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" },
  })
  const licences = (await credits(agent)).join('\n\n').replaceAll('*/', '* /')
  await writeFile('dist/' + output, agent.outputFiles[0].text + '\n/*\n' + licences + '\n*/\n')
  console.log('Built standalone dist/' + output)
}
await buildCommand('agent.mjs', 'wordprefect-mcp.mjs')
await buildCommand('live.mjs', 'wordprefect-live.mjs', {
  PACKAGED: 'true',
  'process.env.WS_NO_BUFFER_UTIL': '"1"',
  'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
})

// Static edition for the existing GitHub Pages origin. Its policy permits
// same-origin font files. Only the standalone and loopback editions embed fonts.
const publicDir = 'dist/wordprefect'
await mkdir(publicDir, { recursive: true })
const styles = await build({
  ...common,
  ...styleEntry,
  outdir: publicDir,
  loader: { '.woff2': 'file' },
  assetNames: '[name]-[hash]',
})
const basename = (file) => file.path.split(/[\\/]/).pop()
const cssText = styles.outputFiles.find((f) => f.path.endsWith('.css')).text
const assets = styles.outputFiles.filter((f) => f.path.endsWith('.woff2'))
for (const font of assets) await writeFile(publicDir + '/' + basename(font), font.contents)
const policy = `<meta content="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-src 'none'; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; media-src 'self' blob:; manifest-src 'self'" http-equiv="Content-Security-Policy"/>
<meta content="strict-origin-when-cross-origin" name="referrer"/>`
const site = html
  .replace('<html lang="en">', '<html lang="en" data-edition="web">')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]+>\n/, '')
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + policy)
  .replace(css.outputFiles[0].text, () => cssText)
if (
  site.includes('data:font/') ||
  site.includes('data:application/font-woff') ||
  !assets.every((font) => site.includes(basename(font)))
)
  throw Error('Check public font paths')
await writeFile(publicDir + '/index.html', site)
const { zipSync } = await import('fflate')
const files = [
  'dist/WordPrefect.html',
  'dist/wordprefect-live.mjs',
  'dist/wordprefect-mcp.mjs',
  'START.txt',
  'Start-Windows.cmd',
  'Start-Mac.command',
  'Start-Linux.sh',
]
const items = {}
for (const name of files) items['WordPrefect/' + name] = await readFile(name)
await writeFile(publicDir + '/WordPrefect.zip', zipSync(items, { level: 9, mtime: new Date(2026, 11, 14) }))
console.log('Built static editor with ' + assets.length + ' fonts and a local download')
