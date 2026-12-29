// Records the video at the top of the README: the real program, a real db.json, and real clicks and keys.
//
//   node tools/demo-video/record.mjs
//
// Needs the built program, Chrome or Edge (or BROWSER with its path) and ffmpeg. Writes docs/demo.mp4 and docs/demo.gif.
// Uses ports 3000, 3100, 8600 and 9344.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const root = path.join(import.meta.dirname, '../..'), windows = process.platform === 'win32'
const program = path.join(root, 'build', windows ? 'mockingblood.exe' : 'mockingblood')
const browserFile = [process.env.BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(file => file && fs.existsSync(file))
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-demo-')), file = path.join(work, 'db.json')
const wait = ms => new Promise(done => setTimeout(done, ms))
fs.writeFileSync(file, `{
  "products": [
    { "id": "1", "name": "Shoes", "price": 50.00 },
    { "id": "2", "name": "Bag", "price": 30.00 }
  ],
  "profile": { "name": "My shop" }
}
`)

const server = spawn(program, [file, '--port', '3100', '--no-browser'], { stdio: 'ignore' })
// The page forbids other pages to show it in a frame, so this takes that rule out. It changes nothing else.
const front = http.createServer((req, res) => {
  const ask = http.request({ host: '127.0.0.1', port: 3100, method: req.method, path: req.url, headers: req.headers }, answer => {
    const { 'content-security-policy': _, ...headers } = answer.headers
    res.writeHead(answer.statusCode, headers)
    answer.pipe(res)
  })
  ask.on('error', () => res.destroy())
  req.pipe(ask)
}).listen(3000, '127.0.0.1')
const studio = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': req.url === '/db.json' ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(fs.readFileSync(req.url === '/db.json' ? file : path.join(import.meta.dirname, 'studio.html')))
}).listen(8600, '127.0.0.1')
const browser = spawn(browserFile, ['--headless=new', '--remote-debugging-port=9344', `--user-data-dir=${path.join(work, 'profile')}`, '--no-first-run', '--hide-scrollbars', '--disable-extensions', '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' })

try {
  let target
  for (let i = 0; i < 100 && !target; i++) { await wait(100); try { target = (await (await fetch('http://127.0.0.1:9344/json/list')).json()).find(t => t.type === 'page') } catch { /* not yet */ } }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise(done => { socket.onopen = done })
  const waiting = new Map(), frames = []
  let next = 0, recording = false, frame = null
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (id) { waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result); waiting.delete(id) }
    if (method === 'Page.screencastFrame') {
      if (recording) frames.push({ data: params.data, at: params.metadata.timestamp })
      call('Page.screencastFrameAck', { sessionId: params.sessionId })
    }
    if (method === 'Runtime.executionContextCreated' && params.context.origin === 'http://localhost:3000' && params.context.auxData?.isDefault) frame = params.context.id
  }
  const call = (method, params = {}) => new Promise(done => { waiting.set(++next, done); socket.send(JSON.stringify({ id: next, method, params })) })
  const run = async (code, contextId) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  await call('Runtime.enable')
  await call('Page.enable')
  await call('Emulation.setFocusEmulationEnabled', { enabled: true })
  await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1.2, mobile: false })
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await call('Page.navigate', { url: 'http://127.0.0.1:8600/' })
  await wait(1200)
  await run(`studio.open('http://localhost:3000/')`)
  await wait(1500)

  const caption = text => run(`studio.caption(${JSON.stringify(text)})`)
  async function click(find) {
    const spot = await run(`(() => { const r = (${find}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`, frame)
    const at = await run(`(() => { const r = document.getElementById('frame').getBoundingClientRect(); return { x: r.x, y: r.y } })()`)
    const x = at.x + spot.x, y = at.y + spot.y
    await run(`studio.cursorTo(${x}, ${y}, 550)`)
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await run('studio.pulse()')
    for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    await wait(180)
  }
  const type = async text => { for (const char of text) { await call('Input.insertText', { text: char }); await wait(85) } }
  const enter = async () => { for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }) }
  const button = name => `[...document.querySelectorAll('button')].find(b => b.textContent === '${name}' && b.checkVisibility())`
  const field = name => `[...document.querySelectorAll('#fields .field')].find(f => f.querySelector('.label')?.textContent === '${name}').querySelector('.input')`

  // ---- The film ----
  recording = true
  await call('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080 })
  await caption('A mock API from one JSON file')
  await wait(700)
  await run(`studio.type('npx mockingblood db.json')`)
  await wait(350)
  await run(`studio.print('Mockingblood is serving db.json  (Ctrl+C stops it)\\n\\n  See and edit your data:  http://localhost:3000\\n\\n  http://localhost:3000/products\\n  http://localhost:3000/profile')`)
  await wait(2200)
  await run('studio.hideTerminal()')
  await caption('See your data, and click to change it')
  await wait(2000)
  await click(`document.querySelector('tbody').rows[0].cells[2].firstChild`)
  await type('45.50')
  await enter()
  await caption('Your app has it on its next request')
  await wait(2800)
  await caption('Add rows too')
  await click(button('Add row'))
  await wait(250)
  await type('Hat')
  await click(field('price'))
  await type('12.00')
  await click(`document.getElementById('save')`)
  await caption('Saved in db.json, and nothing else in it changed')
  await run('studio.cursorTo(900, 760, 700)')
  await wait(3800)
  const end = Date.now() / 1000
  recording = false
  await call('Page.stopScreencast')

  const wanted = ['"price": 45.50', '"name": "Hat"', '"price": 12.00']
  if (!wanted.every(text => fs.readFileSync(file, 'utf8').includes(text))) throw new Error(`Something went wrong during the recording:\n${fs.readFileSync(file, 'utf8')}`)
  const list = []
  frames.forEach(({ data, at }, i) => {
    fs.writeFileSync(path.join(work, `${i}.jpg`), Buffer.from(data, 'base64'))
    list.push(`file '${i}.jpg'`, `duration ${Math.max(0.001, (frames[i + 1]?.at ?? end) - at).toFixed(4)}`)
  })
  fs.writeFileSync(path.join(work, 'list.txt'), `${list.join('\n')}\nfile '${frames.length - 1}.jpg'\n`)
  const seconds = (end - frames[0].at).toFixed(2), docs = path.join(root, 'docs')
  fs.mkdirSync(docs, { recursive: true })
  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { cwd: work, stdio: 'inherit' })
  ffmpeg('-f', 'concat', '-safe', '0', '-i', 'list.txt', '-t', seconds, '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', path.join(docs, 'demo.mp4'))
  ffmpeg('-i', path.join(docs, 'demo.mp4'), '-vf', 'fps=12,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', path.join(docs, 'demo.gif'))
  console.log(`${frames.length} frames, ${seconds} s`)
} finally {
  for (const child of [server, browser]) child.kill()
  front.close(); studio.close(); front.closeAllConnections(); studio.closeAllConnections()
  await wait(600)
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
process.exit()
