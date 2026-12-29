// Tries to damage a db.json by using the built program the hard way: many writes at once, being killed, a locked or
// read-only file, and edits by others.
//
//   node compare/saving.mjs [program]        (build/mockingblood.exe or build/mockingblood unless given)
//
// Works in a new temporary folder and deletes it afterwards.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const windows = process.platform === 'win32'
const program = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../build', windows ? 'mockingblood.exe' : 'mockingblood'))
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-saving-'))
const wait = ms => new Promise(done => setTimeout(done, ms))
const SEED = '{\n  "rows": [\n    { "id": "1", "n": 1.0 }\n  ],\n  "big": 12345678901234567890\n}\n'

let port = 34700, failed = 0
const running = new Set()
const checker = say => (what, right, more = '') => { if (!right) failed++; say(`${right ? 'ok    ' : 'WRONG '} ${what}${more === '' ? '' : `: ${more}`}`) }

async function start(file) {
  const child = spawn(program, [file, '--port', String(++port), '--no-browser'], { stdio: ['ignore', 'ignore', 'pipe'] })
  running.add(child)
  const server = { url: `http://localhost:${port}`, log: '', child }
  child.stderr.on('data', part => { server.log += part })
  server.stop = () => new Promise(done => { running.delete(child); if (child.exitCode !== null || child.signalCode) return done(); child.once('exit', done); child.kill('SIGKILL') })
  for (let i = 0; i < 100; i++) { try { await fetch(server.url); return server } catch { await wait(30) } }
  throw new Error(`Mockingblood did not start:\n${server.log}`)
}

const send = async (server, method, address, body) => {
  const answer = await fetch(server.url + address, { method, body: body && JSON.stringify(body) })
  return { status: answer.status, body: await answer.json() }
}
const make = (name, text = SEED) => { const place = path.join(folder, name); fs.mkdirSync(place); const file = path.join(place, 'db.json'); fs.writeFileSync(file, text); return file }
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const beside = file => fs.readdirSync(path.dirname(file)).filter(name => name !== path.basename(file))
const numbers = file => read(file).rows.map(row => row.n)
const hasAll = (file, count) => { const there = new Set(numbers(file)); return Array.from({ length: count }, (_, i) => 100 + i).every(n => there.has(n)) && new Set(read(file).rows.map(row => row.id)).size === count + 1 }

const tests = {
  async 'many writes'(check, say) {
    const file = make('many'), server = await start(file)
    const before = performance.now()
    const all = await Promise.all(Array.from({ length: 100 }, (_, i) => send(server, 'POST', '/rows', { n: 100 + i })))
    const took = Math.round(performance.now() - before)
    check('100 writes at once are all in a valid db.json', all.every(a => a.status === 201) && hasAll(file, 100), `${took} ms`)
    check('nothing else in the file changed', fs.readFileSync(file, 'utf8').startsWith(SEED.slice(0, SEED.indexOf('\n  ],'))) && fs.readFileSync(file, 'utf8').endsWith('  "big": 12345678901234567890\n}\n'))
    check('no temporary files are left', beside(file).length === 0)
    await server.stop()

    const quick = make('quick'), second = await start(quick), sent = []
    for (let i = 0; i < 100; i++) { sent.push(send(second, 'POST', '/rows', { n: 100 + i })); await wait(i % 3) }
    const answers = await Promise.all(sent)
    check('100 quick writes in a row are all in the file', answers.every(a => a.status === 201) && hasAll(quick, 100))
    await second.stop()
  },

  async 'mixed writes with a reader'(check, say) {
    const file = make('mixed', JSON.stringify({ rows: Array.from({ length: 50 }, (_, i) => ({ id: String(i), n: i })) }, null, 2)), server = await start(file)
    let done = false, reads = 0, broken = 0
    const reader = (async () => { while (!done) { try { const text = fs.readFileSync(file, 'utf8'); reads++; try { JSON.parse(text) } catch { broken++ } } catch {} await wait(0) } })()
    const all = await Promise.all(Array.from({ length: 300 }, (_, i) => i % 6 === 5 ? send(server, 'DELETE', `/rows/${i % 50}`) : i % 2 ? send(server, 'PATCH', `/rows/${(i % 6) + 30}`, { n: i }) : send(server, 'POST', '/rows', { n: 1000 + i })))
    done = true; await reader
    const deleted = all.filter((a, i) => i % 6 === 5 && a.status === 200).length
    check('300 mixed writes at once give the right number of rows', read(file).rows.length === 50 + 150 - deleted && all.every(a => a.status < 500), `${deleted} deleted`)
    check('another program never saw a broken file', broken === 0 && reads > 0, `${reads} reads`)
    await server.stop()
  },

  async 'killed while writing'(check, say) {
    const file = make('killed')
    let confirmed = 0, bad = 0, missing = 0
    for (let round = 0; round < 12; round++) {
      const server = await start(file), sure = []
      let n = 1000 * (round + 1), stopped = false
      const writers = Array.from({ length: 8 }, async () => { while (!stopped) { const mine = n++; try { if ((await send(server, 'POST', '/rows', { n: mine })).status === 201) sure.push(mine) } catch { return } } })
      await wait(40 + round * 17)
      await server.stop(); stopped = true
      await Promise.all(writers)
      try { const there = new Set(numbers(file)); missing += sure.filter(x => !there.has(x)).length } catch { bad++ }
      confirmed += sure.length
    }
    check('12 kills never damaged the file', bad === 0)
    check('every confirmed write was in it', missing === 0 && confirmed > 0, `${confirmed} writes`)
    const old = path.join(path.dirname(file), '.db.json.blood-tmp-1-1'), mine = path.join(path.dirname(file), 'mine.json')
    fs.writeFileSync(old, 'x'); fs.writeFileSync(mine, 'x')
    for (const name of beside(file)) fs.utimesSync(path.join(path.dirname(file), name), new Date(Date.now() - 1e6), new Date(Date.now() - 1e6))
    const count = beside(file).length, server = await start(file)
    check('the next start deletes only old temporary files', beside(file).join() === 'mine.json', `${count} files before`)
    await server.stop()
  },

  async 'read-only file'(check, say) {
    const file = make('readonly'), server = await start(file)
    fs.chmodSync(file, 0o444)
    const answer = await send(server, 'PATCH', '/rows/1', { n: 2 })
    check('a read-only file is not replaced', answer.status === 500 && fs.readFileSync(file, 'utf8') === SEED && (fs.statSync(file).mode & 0o200) === 0 && beside(file).length === 0, answer.body.error.replace(folder, ''))
    check('and the data did not change', (await send(server, 'GET', '/rows/1')).body.n === 1)
    fs.chmodSync(file, 0o644)
    check('it works again when it may be written', (await send(server, 'PATCH', '/rows/1', { n: 2 })).status === 200 && read(file).rows[0].n === 2)
    await server.stop()
  },

  async 'locked file'(check, say) {
    if (!windows) return
    for (const share of ['None', 'Read']) {
      const file = make(`locked${share}`), server = await start(file)
      const locker = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file}', 'Open', 'Read', '${share}'); 'locked'; [Console]::In.ReadLine(); $f.Close(); 'free'`], { stdio: ['pipe', 'pipe', 'ignore'] })
      running.add(locker)
      const said = () => new Promise(done => locker.stdout.once('data', done))
      await said()
      const answer = await send(server, 'PATCH', '/rows/1', { n: 2 }), reading = await send(server, 'GET', '/rows/1')
      locker.stdin.write('\n'); await new Promise(done => locker.once('exit', done)); running.delete(locker)
      check(`a file that another program locked (sharing: ${share}) stays as it was`, answer.status >= 500 && fs.readFileSync(file, 'utf8') === SEED && beside(file).length === 0, answer.status)
      check('  the data can still be read, and saving works afterwards', reading.body.n === 1 && (await send(server, 'PATCH', '/rows/1', { n: 3 })).status === 200 && read(file).rows[0].n === 3)
      await server.stop()
    }
  },

  async 'edits by others'(check, say) {
    const file = make('edits'), server = await start(file)
    let right = true
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"id": "1", "n": [^ ]+/, `"id": "1", "n": ${i + 100}`))
      if (i % 2) right &&= (await send(server, 'GET', '/rows/1')).body.n === i + 100
      right &&= (await send(server, 'POST', '/rows', { n: i })).status === 201 && read(file).rows[0].n === i + 100
    }
    check('30 edits in an editor show up at once and are kept by the next save', right && read(file).rows.length === 31)

    const broken = '{\n  "rows": [\n    { "id": "1" "n": 5 }\n  ]\n}\n'
    fs.writeFileSync(file, broken)
    const reading = await send(server, 'GET', '/rows/1'), writing = await send(server, 'DELETE', '/rows/1')
    check('a file with a mistake keeps the last good data', reading.body.n === 129)
    check('it is not overwritten, and the answer says where the mistake is', writing.status === 503 && writing.body.error.includes('line 3, column 17') && fs.readFileSync(file, 'utf8') === broken, writing.body.error.replace(folder, ''))
    fs.writeFileSync(file, SEED)
    check('it works again when the mistake is gone', (await send(server, 'PATCH', '/rows/1', { n: 6 })).status === 200 && read(file).rows[0].n === 6)
    check('the terminal says each thing once', server.log.split('has a mistake').length === 2 && server.log.split('fine again').length === 2)
    await server.stop()
  },

  async 'odd places'(check, say) {
    const place = path.join(folder, 'Bjørk & co, 日本')
    fs.mkdirSync(place)
    const file = path.join(place, 'my dåta.json')
    fs.writeFileSync(file, SEED)
    const server = await start(file)
    check('a path with spaces and other letters works', (await send(server, 'PATCH', '/rows/1', { n: 'é😀' })).status === 200 && read(file).rows[0].n === 'é😀' && beside(file).length === 0)
    await server.stop()
    const target = make('linked'), link = path.join(folder, 'link.json')
    try { fs.symlinkSync(target, link) } catch { say('skipped: links to files are not allowed on this computer'); return }
    const linked = await start(link)
    check('a link stays a link, and the file it leads to is saved', (await send(linked, 'PATCH', '/rows/1', { n: 2 })).status === 200 && fs.lstatSync(link).isSymbolicLink() && read(target).rows[0].n === 2)
    await linked.stop()
  },
}

try {
  // Each has its own file and server, so they run at the same time.
  await Promise.all(Object.entries(tests).map(async ([name, test]) => {
    const lines = [], say = line => lines.push(line)
    try { await test(checker(say), say) } catch (error) { failed++; say(error.stack) }
    console.log(`\n${name}\n${lines.join('\n')}`)
  }))
  console.log('\nlarge file')
  const file = make('large', JSON.stringify({ rows: Array.from({ length: 100000 }, (_, i) => ({ id: String(i), name: `Row ${i}`, n: i })) }, null, 2)), server = await start(file)
  const times = []
  for (const [method, address, body] of [['GET', '/rows/99999'], ['PATCH', '/rows/99999', { n: 1 }], ['POST', '/rows', { n: 2 }], ['DELETE', '/rows/5']]) { const from = performance.now(); await send(server, method, address, body); times.push(`${method} ${Math.round(performance.now() - from)} ms`) }
  console.log(`info   100,000 rows, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB: ${times.join(', ')}`)
  await server.stop()
} catch (error) {
  failed++
  console.log(error)
} finally {
  for (const child of running) child.kill('SIGKILL')
  await wait(200)
  fs.rmSync(folder, { recursive: true })
}
console.log(failed ? `\n${failed} wrong` : '\nAll right')
process.exitCode = failed ? 1 : 0
