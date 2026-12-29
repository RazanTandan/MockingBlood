// Checks what the options of the built program do: --delay, --read-only, --host and --allow-origin.
//
//   node compare/options.mjs [program]        (build/mockingblood.exe or build/mockingblood unless given)
//
// Works in a new temporary folder and deletes it afterwards. It never opens the API to the network, because that makes
// Windows ask about the firewall. The rules for it are tested in guard_tests.blood.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const program = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../build', process.platform === 'win32' ? 'mockingblood.exe' : 'mockingblood'))
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-options-'))
const wait = ms => new Promise(done => setTimeout(done, ms))
const SEED = '{ "rows": [ { "id": "1", "n": 1 } ] }\n'
const running = new Set()
let port = 24850, failed = 0

/** Sends a request on a connection of its own, and measures it. */
function send(server, method, address, { body, headers = {}, host = server.host } = {}) {
  const from = performance.now()
  return new Promise((done, fail) => {
    const request = http.request({ host, port: server.port, method, path: address, headers, agent: false }, answer => {
      let text = ''
      answer.on('data', part => { text += part })
      answer.on('end', () => done({ status: answer.statusCode, headers: answer.headers, body: text, ms: performance.now() - from }))
    })
    request.on('error', fail)
    request.end(body)
  })
}

async function start(options, host = '127.0.0.1') {
  const file = path.join(folder, `${++port}.json`)
  fs.writeFileSync(file, SEED)
  const child = spawn(program, [file, '--port', String(port), '--no-browser', ...options], { stdio: ['ignore', 'ignore', 'pipe'] })
  const server = { port, host, file, log: '' }
  running.add(child)
  child.stderr.on('data', part => { server.log += part })
  for (let i = 0; i < 100; i++) { try { await send(server, 'GET', '/'); return server } catch { await wait(30) } }
  throw new Error(`Mockingblood did not start:\n${server.log}`)
}

const tests = {
  async delay(check) {
    const server = await start(['--delay', '500'])
    const one = await send(server, 'GET', '/rows')
    check('an answer waits', one.ms >= 500 && one.ms < 700, `${Math.round(one.ms)} ms`)
    const page = await Promise.all(['/', '/__mockingblood/state', '/__mockingblood/page.js'].map(address => send(server, 'GET', address)))
    check('the page itself does not', page.every(a => a.status === 200 && a.ms < 200))
    check('nor what it loads', (await send(server, 'GET', '/rows', { headers: { 'X-Mockingblood-Page': '1' } })).ms < 200)
    check('nor the question of a browser before a request', (await send(server, 'OPTIONS', '/rows', { headers: { Origin: 'http://localhost:5173' } })).ms < 200)
    check('errors wait too', (await send(server, 'GET', '/nope')).ms >= 500)
    const from = performance.now()
    const many = Promise.all(Array.from({ length: 150 }, () => send(server, 'GET', '/rows')))
    await wait(250)
    const meanwhile = await send(server, 'GET', '/__mockingblood/state')
    const answers = await many, took = Math.round(performance.now() - from)
    check('150 at once wait at the same time', answers.every(a => a.status === 200) && took < 1000, `${took} ms`)
    check('and the page answers in the meantime', meanwhile.ms < 200, `${Math.round(meanwhile.ms)} ms`)
    // Changes are saved one after another, so these take longer together.
    const changes = await Promise.all(Array.from({ length: 50 }, (_, i) => send(server, 'POST', '/rows', { body: `{ "n": ${i} }` })))
    check('50 changes at once are all saved', changes.every(a => a.status === 201) && JSON.parse(fs.readFileSync(server.file)).rows.length === 51)
  },

  async 'longest delay'(check) {
    const server = await start(['--delay', '30000'])
    const one = await send(server, 'GET', '/rows')
    check('30 seconds work too', one.status === 200 && one.ms >= 30000, `${Math.round(one.ms)} ms`)
  },

  async 'read-only'(check) {
    const server = await start(['--read-only'])
    const before = fs.statSync(server.file).mtimeMs
    const changes = [['POST', '/rows'], ['PUT', '/rows/1'], ['PATCH', '/rows/1'], ['DELETE', '/rows/1'], ['POST', '/nope']]
    const answers = await Promise.all(changes.map(([method, address]) => send(server, method, address, { body: method === 'DELETE' ? undefined : '{ "n": 2 }' })))
    check('every change is refused, with the reason', answers.every(a => a.status === 403 && a.body.includes('--read-only')))
    check('the file was not touched', fs.readFileSync(server.file, 'utf8') === SEED && fs.statSync(server.file).mtimeMs === before)
    check('reading works', (await send(server, 'GET', '/rows?n=1')).body.includes('"id": "1"'))
    fs.writeFileSync(server.file, SEED.replace('"n": 1', '"n": 77'))
    check('edits in an editor still show up', (await send(server, 'GET', '/rows/1')).body.includes('77'))
  },

  async 'other websites'(check) {
    const [strict, open] = await Promise.all([start([]), start(['--allow-origin', 'https://good.example', '--allow-origin=null'])])
    const from = (server, origin) => send(server, 'GET', '/rows', { headers: { Origin: origin } })
    const refused = [await from(strict, 'https://good.example'), await from(strict, 'null'), await from(strict, 'null'), await from(open, 'https://evil.example')]
    check('are refused by default', refused.every(a => a.status === 403 && !a.headers['access-control-allow-origin']))
    check('the answer names the option', refused[0].body.includes('--allow-origin https://good.example') && refused[1].body.includes('--allow-origin null'))
    check('and the terminal does so once', strict.log.split('--allow-origin null').length === 2 && strict.log.split('--allow-origin https://good.example').length === 2, JSON.stringify(strict.log))
    const allowed = [await from(open, 'https://good.example'), await from(open, 'null')]
    check('those that were given are allowed', allowed.every(a => a.status === 200) && allowed.map(a => a.headers['access-control-allow-origin']).join() === 'https://good.example,null')
  },

  async 'large requests'(check) {
    const server = await start([]), headers = { Origin: 'http://localhost:5173' }
    const post = size => send(server, 'POST', '/rows', { headers, body: JSON.stringify({ text: 'x'.repeat(size) }) })
    check('1 MB is accepted', (await post(1024 * 1024 - 11)).status === 201)
    const before = fs.readFileSync(server.file, 'utf8')
    for (const size of [1024 * 1024 - 10, 5_000_000]) {
      const large = await post(size)
      check(`${size.toLocaleString('en')} letters are refused, and a page can read why`, large.status === 413 && large.body.includes('larger than 1 MB') && large.headers['access-control-allow-origin'] === headers.Origin, `${large.status}`)
    }
    check('the file was not touched', fs.readFileSync(server.file, 'utf8') === before)
  },

  async 'a port that is in use'(check) {
    for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
      const other = http.createServer((_, answer) => answer.end('another app')), at = ++port
      if (!await new Promise(done => other.once('error', () => done(false)).listen(at, host, () => done(true)))) { check(`an app on ${host} cannot be tried here`, true); continue }
      try {
        const file = path.join(folder, `${at}.json`)
        fs.writeFileSync(file, SEED)
        const child = spawn(program, [file, '--port', String(at), '--no-browser'], { stdio: ['ignore', 'ignore', 'pipe'] })
        running.add(child)
        let log = ''
        child.stderr.on('data', part => { log += part })
        const code = await Promise.race([new Promise(done => child.once('close', done)), wait(5000).then(() => 'still running')])
        check(`another app on ${host} is noticed`, code === 1 && log.includes(`Try --port ${at + 1}`), code === 1 ? '' : `${code}`)
      } finally {
        other.close()
        other.closeAllConnections()
      }
    }
  },

  async host(check) {
    // On a Mac, only 127.0.0.1 is there unless someone adds others.
    if (process.platform === 'darwin') return check('--host is skipped on a Mac', true)
    const server = await start(['--host', '127.0.0.2'], '127.0.0.2')
    check('the given address answers', (await send(server, 'GET', '/rows')).status === 200)
    check('and the message names it', server.log.includes(`http://127.0.0.2:${server.port}/rows`), JSON.stringify(server.log))
    check('no other address does', await send(server, 'GET', '/rows', { host: '127.0.0.1' }).then(() => false, () => true))
    check('names of others are refused', (await send(server, 'GET', '/rows', { headers: { Host: 'evil.example' } })).status === 403)
  },
}

try {
  await Promise.all(Object.entries(tests).map(async ([name, test]) => {
    const lines = []
    const check = (what, right, more = '') => { if (!right) failed++; lines.push(`${right ? 'ok    ' : 'WRONG '} ${what}${more === '' ? '' : `: ${more}`}`) }
    try { await test(check) } catch (error) { failed++; lines.push(error.stack) }
    console.log(`\n${name}\n${lines.join('\n')}`)
  }))
} finally {
  for (const child of running) child.kill()
  await wait(300)
  fs.rmSync(folder, { recursive: true, maxRetries: 10, retryDelay: 200 })
}
console.log(failed ? `\n${failed} wrong` : '\nAll right')
process.exitCode = failed ? 1 : 0
