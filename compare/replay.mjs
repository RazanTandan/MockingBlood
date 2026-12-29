// Sends the requests recorded from json-server to Mockingblood and compares the answers.
//
//   node compare/replay.mjs [program]        (build/mockingblood.exe or build/mockingblood unless given)
//
// Compares status codes, the main headers and bodies. Bodies are compared as JSON values, so spacing does not matter.
// A difference listed in ON_PURPOSE must be exactly as described there. Every other difference fails.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const here = import.meta.dirname
const program = path.resolve(process.argv[2] ?? path.join(here, '../build', process.platform === 'win32' ? 'mockingblood.exe' : 'mockingblood'))

// The groups of requests that should match. `etag` is left out: Mockingblood sends no ETag (PLAN.md, section 4).
const GROUPS = [
  { file: 'json-server-1.0.0-beta.15.json', names: ['read', 'protocol', 'filter', 'sortpage', 'post', 'badjson', 'types', 'put', 'patch', 'delete', 'save'] },
  { file: 'json-server-1.0.0-beta.15-odd.json', names: ['odd'] },
  { file: 'json-server-1.0.0-beta.15-changes.json', names: ['values', 'emptybody', 'missingbad', 'addresses', 'ids'] },
  { file: 'json-server-1.0.0-beta.15-queries.json', names: ['compare', 'words', 'nested', 'odd', 'sort', 'pages'] },
  { file: 'json-server-1.0.0-beta.15-sorting.json', names: ['order'] },
]

// PLAN.md, section 4. `status` is what Mockingblood answers instead.
const ON_PURPOSE = [
  { when: r => ['/__proto__', '/constructor'].includes(r.path), status: 404, why: 'odd addresses are not resources' },
  { when: r => r.headers?.Host === 'evil.example', status: 403, why: 'requests for another host are refused' },
  { when: r => /\?(tags\[0\]|maker\[name\])=/.test(r.path), status: 400, why: 'nested fields are written with a dot, and the answer says so' },
  { when: (r, recorded) => recorded.status === 500, status: 400, why: 'broken JSON is the mistake of the sender, and the answer says where it is' },
  { when: r => r.headers?.Origin === 'https://evil.example', status: 403, why: 'other websites may not use the API' },
  { when: r => /[?&](_embed|_where)=/.test(r.path), status: 400, why: 'what is not supported is an error, not a wrong answer' },
  { when: r => r.path.endsWith('=%ZZ'), status: 400, why: "Blood's http package refuses broken percent codes" },
]

// Queries that find other rows on purpose, with the IDs of the rows that Mockingblood finds, in order.
const OTHER_ROWS = [
  { why: 'an ID that looks like a number can be found', rows: {
    '/products?id=1': '1', '/products?id:in=1,3': '1,3', '/items?id:eq=10': '10', '/items?id:ne=1': '2,10,9,b,a',
  } },
  { why: 'a nested field that is missing does not fit, like any other missing field', rows: {
    '/products?maker.name:eq=sam': '1,3', '/products?maker.name=sam&price:gt=10': '1',
    '/items?maker.name=sam': '1', '/items?maker.name:eq=kim': '2', '/items?maker.name:ne=sam': '2,9', '/items?maker.name:gt=a': '1,2',
    '/items?maker.name:contains=s': '1', '/items?maker.name:in=sam,kim': '1,2', '/items?maker.name=null': '9', '/items?maker.address.zip=100': '1',
    '/items?maker.address.zip:gt=1': '1', '/items?maker.address.zip:ne=100': '', '/items?maker.address=1': '', '/items?maker.name.length=3': '',
    '/items?tags.length=2': '', '/items?a.b=1': '', '/items?maker.=1': '', '/items?.name=apple': '', '/items?maker..name=sam': '', '/items?gone.name=1': '',
    '/items?gone.name:ne=1': '', '/items??n=5': '', '/items?constructor=1': '', '/items?__proto__=1': '', '/items?__proto__.x=1': '', '/items?toString:ne=1': '',
    '/items?name.length=5': '',
  } },
  { why: 'every kind of value has one place when sorting, and equal rows keep the order of the file', rows: {
    '/items?_sort=s': '2,1,10,9,b,a', '/items?_sort=-s': 'b,a,9,10,1,2', '/items?_sort=flag': 'b,1,2,10,9,a', '/items?_sort=-flag': '10,9,a,2,1,b',
    '/items?_sort=note': '10,b,2,1,9,a', '/items?_sort=-note': '9,a,1,2,b,10', '/items?_sort=maker': '1,2,9,b,10,a', '/items?_sort=maker.name': '2,1,9,10,b,a',
    '/items?_sort=-maker.name': '10,b,a,9,1,2', '/items?_sort=tags.0': '1,2,10,9,b,a', '/items?_sort=checked_in,-n': '1,2,b,a,9,10',
    '/rows?_sort=stock': 'r7,r1,r3,r2,r0,r4,r5,r6', '/rows?_sort=-stock': 'r6,r5,r4,r0,r2,r1,r3,r7', '/rows?_sort=on': 'r1,r4,r6,r0,r3,r7,r5,r2',
    '/rows?_sort=-on': 'r2,r5,r0,r3,r7,r1,r4,r6', '/rows?_sort=code': 'r0,r3,r1,r5,r6,r7,r2,r4', '/rows?_sort=-code': 'r4,r2,r7,r6,r5,r1,r3,r0',
    '/rows?_sort=list': 'r2,r0,r7,r5,r4,r1,r6,r3',
    '/words?_sort=name': 'w12,w24,w25,w20,w21,w22,w2,w5,w8,w16,w11,w9,w30,w29,w10,w17,w0,w19,w18,w26,w6,w7,w28,w27,w23,w15,w14,w13,w1,w3,w4',
    '/words?_sort=-name': 'w4,w3,w1,w13,w14,w15,w23,w27,w28,w7,w6,w26,w18,w19,w0,w17,w10,w29,w30,w9,w11,w16,w8,w5,w2,w22,w21,w20,w25,w24,w12',
  } },
]

// Changes that json-server confirmed with 200 or 201 and then lost, because the next request came quickly.
// Mockingblood must still have them, so they are put back into what json-server answered. `after` is the number of
// the request that made the change.
const LOST = [
  { group: 'post', after: 2, find: '{"id":"(made)","name":"Duplicate"}', put: '{"name":"Own id","id":"(made)"},{"id":"(made)","name":"Duplicate"}', onlyLists: true },
  { group: 'types', after: 3, find: '{"name":"charset","id":"(made)"}', put: '{"name":"no type","id":"(made)"},{"name":"charset","id":"(made)"}', onlyLists: true },
  { group: 'patch', after: 2, find: '"tags":["a","b"],"maker":{"name":"sam","city":"Oslo"}', put: '"tags":["a","b"],"maker":{"name":"new"}' },
]

function withLost(group, step, json) {
  const lost = LOST.find(l => l.group === group && step > l.after && !(l.onlyLists && !json.includes('[')))
  return lost ? json.replace(lost.find, lost.put) : json
}

function send(port, request) {
  return new Promise((resolve, reject) => {
    const headers = { ...request.headers }
    if (request.body !== undefined) headers['Content-Length'] = Buffer.byteLength(request.body)
    const req = http.request({ host: '127.0.0.1', port, method: request.method, path: request.path, headers, agent: false, timeout: 5000 }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', part => { body += part })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('timeout', () => req.destroy(new Error('no answer within 5 seconds')))
    req.on('error', reject)
    req.end(request.body)
  })
}

const parse = text => { try { return JSON.parse(text) } catch { return text } }
// IDs made by either server are random: 11 letters, digits, - or _.
const settle = value => JSON.stringify(value, (key, v) => key === 'id' && /^[\w-]{11}$/.test(v) ? '(made)' : v)

// `a,b` and `a, b` mean the same in a header.
const list = header => header?.split(',').map(part => part.trim()).join(', ')

function differences(group, step, request, recorded, answer, seed) {
  const other = OTHER_ROWS.find(o => Object.hasOwn(o.rows, request.path))
  if (other) {
    const list = seed[request.path.slice(1).split('?')[0]], ids = other.rows[request.path]
    const want = JSON.stringify(ids ? ids.split(',').map(id => list.find(row => String(row.id) === id)) : [])
    if (want === JSON.stringify(parse(recorded.body))) return { found: ['json-server gives the same rows, so this is not a difference'] }
    const got = JSON.stringify(parse(answer.body))
    return { planned: other, found: got === want && answer.status === 200 ? [] : [`body: planned ${want}, Mockingblood ${got}`] }
  }
  const planned = ON_PURPOSE.find(p => p.when(request, recorded))
  if (planned) return { planned, found: answer.status === planned.status ? [] : [`status ${answer.status}, not ${planned.status} as planned`] }
  const found = []
  const theirs = Object.fromEntries(Object.entries(recorded.headers).map(([name, value]) => [name.toLowerCase(), value]))
  const compare = (what, want, got) => { if (want !== got) found.push(`${what}: json-server ${want}, Mockingblood ${got}`) }
  compare('status', recorded.status, answer.status)
  if (request.path === '/') return { found } // Each has its own start page.
  // json-server sends plain text for addresses it cannot read. Mockingblood sends every error as JSON.
  if (!theirs['content-type']?.startsWith('text/plain')) {
    compare('Content-Type', theirs['content-type'], answer.headers['content-type'])
    const want = settle(parse(recorded.body)), whole = withLost(group, step, want)
    compare('body', whole, settle(parse(answer.body)))
    if (whole !== want) return { planned: { why: 'json-server lost a change that it had confirmed' }, found }
  }
  if (request.headers?.Origin) {
    // Mockingblood names the page's address, where json-server allows everyone with *.
    compare('Access-Control-Allow-Origin', request.headers.Origin, answer.headers['access-control-allow-origin'])
    for (const name of ['access-control-allow-methods', 'access-control-allow-headers']) compare(name, list(theirs[name]), list(answer.headers[name]))
  }
  return { found }
}

async function start(seed, port) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-replay-'))
  const file = path.join(folder, 'db.json')
  fs.writeFileSync(file, seed)
  const child = spawn(program, [file, '--port', String(port), '--no-browser'], { stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  child.stderr.on('data', part => { log += part })
  child.on('error', error => { log += error.message })
  const stop = async () => {
    if (child.exitCode === null && child.pid) await new Promise(done => { child.once('exit', done); child.kill() })
    fs.rmSync(folder, { recursive: true })
  }
  for (let tries = 0; tries < 100; tries++) {
    try { await send(port, { method: 'GET', path: '/' }); return { stop, file } } catch { await new Promise(done => setTimeout(done, 50)) }
  }
  await stop()
  throw new Error(`Mockingblood did not start:\n${log}`)
}

// The file at the end, as JSON. json-server writes number IDs as text and may add a $schema; Mockingblood does neither.
function content(text) {
  const { $schema, ...data } = parse(text)
  return settle(JSON.parse(JSON.stringify(data, (key, v) => key === 'id' && typeof v === 'number' ? String(v) : v)))
}

// Each group has its own server and its own file, so the groups run at the same time.
async function replay(recording, name, port) {
  const lines = [], count = { same: 0, planned: 0, failed: 0, files: 0 }
  const { stop, file } = await start(recording.seed, port), seed = parse(recording.seed)
  try {
    const { steps, fileAfter = '(unchanged)' } = recording.scenarios[name]
    for (const [i, { request, answer: recorded }] of steps.entries()) {
      const result = differences(name, i + 1, request, recorded, await send(port, request), seed)
      const label = `${request.method} ${request.path}`
      if (result.found.length) { count.failed++; lines.push(`DIFFERENT  ${label}\n  ${result.found.join('\n  ')}`) }
      else if (result.planned) { count.planned++; lines.push(`on purpose ${label}: ${result.planned.why}`) }
      else count.same++
    }
    const now = fs.readFileSync(file, 'utf8')
    const changed = fileAfter !== '(unchanged)'
    const want = changed ? withLost(name, Infinity, content(fileAfter)) : recording.seed
    const got = changed ? content(now) : now
    if (want === got) count.files++
    else { count.failed++; lines.push(`DIFFERENT  the file after "${name}"\n  expected ${want}\n  found ${got}`) }
  } finally { await stop() }
  return { lines, count }
}

let port = 34500
const results = await Promise.all(GROUPS.flatMap(({ file, names }) => {
  const recording = JSON.parse(fs.readFileSync(path.join(here, 'recorded', file), 'utf8'))
  return names.map(name => replay(recording, name, ++port))
}))
for (const { lines } of results) for (const line of lines) console.log(line)
const total = key => results.reduce((sum, { count }) => sum + count[key], 0)
console.log(`\n${total('same')} the same as json-server, ${total('planned')} different on purpose, ${total('failed')} different by mistake`)
console.log(`${total('files')} of ${results.length} files as they should be at the end`)
process.exitCode = total('failed') ? 1 : 0
