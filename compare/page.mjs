// Uses the page at `/` in a real browser, the way a person would, and checks db.json and what an app gets.
//
//   node compare/page.mjs [program] [--pictures folder]
//
// Needs Chrome or Edge. Set BROWSER to its path if it is not found. Works in a new temporary folder and with a new
// browser profile, and deletes both afterwards.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const windows = process.platform === 'win32'
const args = process.argv.slice(2), at = args.indexOf('--pictures')
const pictures = at >= 0 ? args.splice(at, 2)[1] : null
const program = path.resolve(args[0] ?? path.join(import.meta.dirname, '../build', windows ? 'mockingblood.exe' : 'mockingblood'))
const browser = [process.env.BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(file => file && fs.existsSync(file))
if (!browser) { console.log('No Chrome or Edge found. Set BROWSER to its path.'); process.exit(1) }

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-page-'))
const wait = ms => new Promise(done => setTimeout(done, ms))
const running = []
let failed = 0
const STOP = new Error('stop')

/** One part of the test. It keeps its lines together, because the parts run at the same time. */
function part() {
  const lines = [], say = line => lines.push(line)
  const check = (what, right, more = '') => { if (!right) failed++; say(`${right ? 'ok    ' : 'WRONG '} ${what}${right || more === '' ? '' : `: ${more}`}`) }
  /** Waits for something. The rest of the part makes no sense without it, so a miss ends the part. */
  async function until(what, test, time = 5000) {
    const end = performance.now() + time
    let last
    while (performance.now() < end) { try { last = await test(); if (last) { check(what, true); return last } } catch (error) { last = error.message } await wait(25) }
    check(what, false, `not after ${time} ms, ${last}`)
    throw STOP
  }
  return { say, check, until, print: () => console.log(lines.join('\n')) }
}

function startProgram(file, port, ...options) {
  const child = spawn(program, [file, '--port', String(port), '--no-browser', ...options], { stdio: 'ignore' })
  running.push(child)
  return child
}
async function answers(url) { for (let i = 0; i < 100; i++) { try { await fetch(url); return } catch { await wait(30) } } throw new Error(`${url} does not answer`) }

/** Starts the browser. The first start on a new computer can take many seconds. If it fails, its own messages say why. */
async function startBrowser(port) {
  const child = spawn(browser, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(folder, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  running.push(child)
  let said = '', ended = false
  child.stderr.on('data', data => { said = (said + data).slice(-4000) })
  child.on('exit', () => { ended = true })
  for (const end = performance.now() + 30000; performance.now() < end && !ended;) { try { await fetch(`http://127.0.0.1:${port}/json/version`); return } catch { await wait(50) } }
  throw new Error(`The browser ${ended ? 'stopped' : 'did not answer in 30 seconds'}. It said:\n${said}`)
}

/** A tab of the browser, controlled with the Chrome DevTools Protocol. */
async function open(port, url, { width = 1440, height = 860, dark = false } = {}) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  const waiting = new Map(), problems = []
  let next = 0
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (id) { const { done, fail } = waiting.get(id); waiting.delete(id); return error ? fail(new Error(error.message)) : done(result) }
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Log.entryAdded' && params.entry.level === 'error' && params.entry.source !== 'network') problems.push(params.entry.text)
  }
  const call = (method, params = {}) => new Promise((done, fail) => { waiting.set(++next, { done, fail }); socket.send(JSON.stringify({ id: next, method, params })) })
  await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map(method => call(method)))
  await call('Emulation.setFocusEmulationEnabled', { enabled: true })
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
  const run = async code => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const tab = {
    call, run, problems,
    /** Clicks with a real mouse, where the element is. */
    async click(find) {
      const box = await run(`(() => { const e = ${find}; e.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
      for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1 })
    },
    type: text => call('Input.insertText', { text }),
    async key(key, code = key) { const codes = { Enter: 13, Escape: 27, Tab: 9 }; for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: codes[key], ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }) },
    async picture(name) { if (pictures) { fs.mkdirSync(pictures, { recursive: true }); fs.writeFileSync(path.join(pictures, `${name}.png`), Buffer.from((await call('Page.captureScreenshot')).data, 'base64')) } },
    close: () => { socket.close(); return fetch(`http://127.0.0.1:${port}/json/close/${target.id}`) },
  }
  await call('Page.navigate', { url })
  return tab
}

const SHOP = `{
  "products": [
    { "id": "1", "name": "Shoes", "price": 50.00, "inStock": true, "tags": ["new", "red"] },
    { "id": 2, "name": "Bag", "price": 30, "inStock": false, "barcode": 12345678901234567890 },
    { "id": "3", "name": "<img src=x onerror=alert(1)>", "price": 5.50, "note": null }
  ],
  "orders": [],
  "profile": { "name": "My shop", "open": true, "rating": 4.0, "address": { "city": "Oslo" } },
  "motto": "hello <b>you</b>",
  "version": 3
}
`
const cell = (row, column) => `document.querySelector('tbody').rows[${row}].cells[[...document.querySelectorAll('thead th')].findIndex(th => th.textContent === '${column}')]`
const text = (row, column) => `${cell(row, column)}.textContent`
const button = name => `[...document.querySelectorAll('button')].find(b => b.textContent === '${name}' && b.checkVisibility())`
const field = name => `[...document.querySelectorAll('#fields .field')].find(f => f.querySelector('.label')?.textContent === '${name}').querySelector('.input')`

try {
  const file = path.join(folder, 'db.json'), url = 'http://localhost:24901'
  fs.writeFileSync(file, SHOP)
  const large = path.join(folder, 'large.json')
  fs.writeFileSync(large, JSON.stringify({ rows: Array.from({ length: 100000 }, (_, i) => ({ id: String(i), name: `Row ${i}`, n: i })), odd: [{ id: 'a' }, { id: 'a' }, 5, { n: 1, id: null }, { id: 'x//y' }, { id: '..' }, { id: 'a b/é?#' }], '': [] }))
  const child = startProgram(file, 24901)
  startProgram(large, 24902)
  const fixed = path.join(folder, 'fixed.json')
  fs.writeFileSync(fixed, SHOP)
  startProgram(fixed, 24904, '--read-only', '--delay', '3000')
  await Promise.all([answers(url), answers('http://localhost:24902'), answers('http://localhost:24904'), startBrowser(24903)])
  /** What an app gets on its next request. */
  const app = async (address, options) => (await fetch(url + address, options)).text()
  const now = () => fs.readFileSync(file, 'utf8')

  async function use({ say, check, until }) {
    const tab = await open(24903, url)
    say('\nshowing')
    await until('the first resource is shown', () => tab.run(`${text(0, 'name')} === 'Shoes'`))
    check('numbers look as they do in the file', await tab.run(`${text(0, 'price')} === '50.00' && ${text(1, 'barcode')} === '12345678901234567890'`))
    check('data is shown as text, never as HTML', await tab.run(`${text(2, 'name')} === '<img src=x onerror=alert(1)>' && !document.querySelector('main img')`))
    check('all resources are listed', await tab.run(`[...document.querySelectorAll('nav a')].map(a => a.innerText.replace(/\\s+/g, ' ').trim()).join('|')`) === 'products 3|orders 0|profile|motto|version')
    await tab.picture('products')

    say('\nediting a cell')
    check('Edit and Delete are in sight', await tab.run(`(() => { const r = document.querySelector('.tools .danger').getBoundingClientRect(); return document.elementFromPoint(r.x + 3, r.y + 5) === document.querySelector('.tools .danger') })()`))
    const widths = `[...document.querySelectorAll('thead th')].map(th => Math.round(th.getBoundingClientRect().width)).join()`, wide = await tab.run(widths)
    await tab.click(`${cell(0, 'price')}.firstChild`)
    check('the columns keep their widths', await tab.run(widths) === wide)
    await tab.type('49.90')
    await tab.key('Enter')
    await until('the file has it, and nothing else changed', () => now() === SHOP.replace('50.00', '49.90'))
    check('the app gets it on its next request', (await app('/products/1')).includes('"price": 49.90'))
    await until('the cell shows it and has the focus again', () => tab.run(`${text(0, 'price')} === '49.90' && document.activeElement === ${cell(0, 'price')}.firstChild`))
    await tab.click(`${cell(0, 'price')}.firstChild`)
    await tab.type('cheap')
    await tab.key('Enter')
    await until('text is refused for a number, with the reason', () => tab.run(`document.getElementById('message').innerText.includes('Type a number')`))
    await tab.key('Escape')
    await until('Escape puts the old value back', () => tab.run(`${text(0, 'price')} === '49.90' && document.getElementById('message').hidden`))
    await tab.click(`${cell(0, 'name')}.firstChild`)
    await tab.type('Boots "é😀" </script>')
    await tab.click(`${cell(1, 'name')}.firstChild`)
    await until('a click on another cell saves the first and opens the other', async () => now().includes('"name": "Boots \\"é😀\\" </script>"') && await tab.run(`document.activeElement === ${cell(1, 'name')}.firstChild && document.activeElement.value === 'Bag'`))
    await fetch(`${url}/products/1`, { method: 'PATCH', body: '{"name":"From the app"}' })
    await until('a change by the app shows up while a cell is being edited', () => tab.run(`${text(0, 'name')} === 'From the app' && document.activeElement.value === 'Bag'`))
    await tab.key('Escape')
    await tab.click(`${cell(0, 'note')}.firstChild`)
    await tab.type('fragile')
    await tab.key('Enter')
    await until('an empty cell can be filled', () => now().includes('"tags": ["new", "red"], "note": "fragile" }'))
    // Goes on to another cell before the first is saved.
    await tab.run(`(async () => {
      const next = () => new Promise(done => setTimeout(done, 300)), first = ${cell(1, 'price')}, second = ${cell(2, 'price')}
      first.firstChild.click()
      document.activeElement.value = '30.0'
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      second.firstChild.click()
      await next()
      window.kept = second.firstChild === document.activeElement && second.firstChild.value === '5.50' && first.textContent === '30.0'
      document.activeElement.value = '5.50'
    })()`)
    check('a cell stays open when the one before it is saved', await tab.run('window.kept'))
    await tab.key('Escape')
    await tab.click(`${cell(2, 'price')}.firstChild`)
    await tab.type('6.7')
    const typing = now()
    await app('/products/1', { method: 'PATCH', body: '{ "rating": 5 }' })
    await wait(2500) // The page looks for changes every second.
    check('a new field from the app does not close a cell while you type', await tab.run(`document.activeElement === ${cell(2, 'price')}.firstChild && document.activeElement.value === '6.7'`))
    check('  and saves nothing', now().includes('"price": 5.50') && typing.includes('"price": 5.50'))
    await tab.key('Escape')
    await until('  and its column is there afterwards', () => tab.run(`${text(0, 'rating')} === '5'`))
    fs.writeFileSync(file, typing.replace('"price": 30.0', '"price": 30'))
    await until('  and gone when the field is', () => tab.run(`![...document.querySelectorAll('thead th')].some(th => th.textContent === 'rating') && ${text(1, 'price')} === '30'`))
    const before = now()
    await tab.click(`${cell(1, 'barcode')}.firstChild`)
    await tab.key('Enter')
    await wait(200)
    check('opening a cell without a change writes nothing', now() === before)

    say('\nadding, changing and deleting a row')
    await tab.click(button('Add row'))
    await until('the form knows the fields', () => tab.run(`document.getElementById('dialog').open && document.activeElement === ${field('name')}`))
    await tab.type('Hat')
    await tab.run(`${field('price')}.focus()`)
    await tab.type('12.50')
    await tab.picture('add')
    await tab.key('Enter')
    await until('the new row is in the file with only what was typed', () => /\{ "name": "Hat", "price": 12\.50, "id": "[\w-]{11}" \}/.test(now()))
    check('the app gets it', JSON.parse(await app('/products')).at(-1).name === 'Hat')
    await until('the table shows it', () => tab.run(`document.querySelector('tbody').rows.length === 4 && ${text(3, 'name')} === 'Hat' && !document.getElementById('dialog').open`))

    const other = now()
    await tab.click(`${cell(1, 'name')}.parentNode.querySelector('.tools button')`)
    await tab.run(`${field('price')}.select()`)
    await tab.type('31.0')
    await tab.key('Enter')
    await until('the form changes only what was typed', () => now() === other.replace('"price": 30,', '"price": 31.0,'))
    await until('the form closes', () => tab.run(`!document.getElementById('dialog').open`))
    await tab.click(`${cell(1, 'name')}.parentNode.querySelector('.tools button')`)
    await tab.click(`[...document.querySelectorAll('#fields .field')].find(f => f.querySelector('.label').textContent === 'inStock').querySelector('.remove')`)
    await app('/products/2', { method: 'PATCH', body: '{ "name": "Big bag", "new": true }' })
    await tab.click(button('Add field'))
    await tab.type('colour')
    await tab.run(`document.querySelector('#fields .field:last-child .input').focus()`)
    await tab.type('blue')
    await tab.click(button('Save'))
    await until('a field can be removed and another added, and changes by the app stay', () => now().includes('{ "id": 2, "name": "Big bag", "price": 31.0, "barcode": 12345678901234567890, "new": true, "colour": "blue" }'))
    await until('the form closes again', () => tab.run(`!document.getElementById('dialog').open`))

    await tab.click(`${cell(3, 'name')}.parentNode.querySelector('.danger')`)
    await until('deleting asks first', () => tab.run(`document.getElementById('dialog').open && document.getElementById('dialog-note').textContent.includes('Hat')`))
    await tab.picture('delete')
    await tab.click(button('Cancel'))
    check('Cancel deletes nothing', now().includes('"Hat"'))
    await tab.click(`${cell(3, 'name')}.parentNode.querySelector('.danger')`)
    await tab.click(`document.getElementById('save')`)
    await until('the row is gone from the file', () => !now().includes('"Hat"'))
    check('and for the app', JSON.parse(await app('/products')).length === 3)
    await until('and from the table', () => tab.run(`document.querySelector('tbody').rows.length === 3`))

    say('\nother resources')
    await tab.click(`[...document.querySelectorAll('nav a')].find(a => a.textContent.startsWith('profile'))`)
    await until('an object is shown by field', () => tab.run(`document.querySelector('tbody').rows[2].innerText.replace(/\\s+/g, ' ') .includes('rating 4.0')`))
    await tab.picture('profile')
    await tab.click(`document.querySelector('tbody').rows[1].cells[1].firstChild`)
    await tab.run(`(() => { const s = document.activeElement; s.value = 'false'; s.dispatchEvent(new Event('change')) })()`)
    await until('true or false can be chosen', () => now().includes('"open": false, "rating": 4.0'))
    await tab.click(`document.querySelector('tbody').rows[3].cells[1].firstChild`)
    await tab.run(`document.activeElement.value = '{ "city": "Bergen", "zip": 5003 }'`)
    await tab.click(`document.querySelector('h1')`)
    await until('an object inside can be edited as JSON', () => now().includes('"address": { "city": "Bergen", "zip": 5003 }'))
    await tab.click(`[...document.querySelectorAll('nav a')].find(a => a.textContent.startsWith('orders'))`)
    await until('an empty list says what to do', () => tab.run(`document.getElementById('note').textContent.includes('No rows yet')`))
    await tab.click(button('Add row'))
    await tab.click(button('Add field'))
    await tab.type('total')
    await tab.run(`(() => { const s = document.querySelector('#fields select'); s.value = 'number'; s.dispatchEvent(new Event('change')); document.querySelector('#fields .input').focus() })()`)
    await tab.type('99')
    await tab.click(`document.getElementById('save')`)
    await until('a first row can be added', () => /"orders": \[\s*\{ "total": 99, "id": /.test(now()))
    await until('and the form closes', () => tab.run(`!document.getElementById('dialog').open`))
    check('Save works again at once', await tab.run(`!document.getElementById('save').disabled`))
    await tab.click(`[...document.querySelectorAll('nav a')].find(a => a.textContent.startsWith('motto'))`)
    await until('a single text is shown as text', () => tab.run(`document.querySelector('tbody').innerText.trim() === 'hello <b>you</b>'`))

    say('\ntrying a request')
    await tab.click(`[...document.querySelectorAll('nav a')].find(a => a.textContent.startsWith('products'))`)
    await until('the request fits the resource', () => tab.run(`document.getElementById('path').value === '/products'`))
    await tab.run(`(() => { const m = document.getElementById('method'); m.value = 'POST'; m.dispatchEvent(new Event('change')) })()`)
    await tab.run(`document.getElementById('body').value = ''; document.getElementById('body').focus()`)
    await tab.type('{ "name": "Tried" }')
    await tab.click(button('Send'))
    await until('the answer is shown', () => tab.run(`document.getElementById('answer-status').textContent.startsWith('201 Created') && document.getElementById('answer-body').textContent.includes('"Tried"')`))
    await until('and the table shows the new row', () => tab.run(`${text(3, 'name')} === 'Tried'`))
    check('the example is code for the same request', await tab.run(`document.getElementById('code').textContent.includes('method: "POST"') && document.getElementById('code').textContent.includes('{ "name": "Tried" }')`))
    await tab.picture('request')
    const code = await tab.run(`document.getElementById('code').textContent`)
    check('and that code works in an app', (await new Function(`return (async () => { ${code}; return data })()`)()).name === 'Tried')
    await tab.run(`document.getElementById('path').value = '//evil.example/x'`)
    await tab.click(button('Send'))
    await until('requests to other websites are not sent', () => tab.run(`document.getElementById('answer-status').textContent.includes('must start with one slash')`))
    await tab.call('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: url })
    await tab.call('Page.bringToFront')
    await tab.click(button('Copy address'))
    await until('the address can be copied', () => tab.run(`navigator.clipboard.readText().then(t => t === '${url}/products')`))

    say('\nproblems')
    const good = now()
    fs.writeFileSync(file, good.replace('"name": "Big bag"', '"name" "Big bag"'))
    await until('a mistake in the file is shown with its line', () => tab.run(`!document.getElementById('problem').hidden && document.getElementById('problem').textContent.startsWith('db.json has a mistake on line 4')`))
    await tab.picture('mistake')
    await tab.click(`${cell(0, 'price')}.firstChild`)
    await tab.type('1')
    await tab.key('Enter')
    await until('saving is refused with the reason', () => tab.run(`document.getElementById('message').innerText.includes('Nothing was changed')`))
    await tab.key('Escape')
    fs.writeFileSync(file, good)
    await until('it goes away when the file is fixed', () => tab.run(`document.getElementById('problem').hidden`))
    child.kill()
    await until('a stopped Mockingblood is noticed', () => tab.run(`document.getElementById('live').textContent === 'Not connected'`))
    startProgram(file, 24901)
    await until('and a started one too', () => tab.run(`document.getElementById('live').textContent === 'Live'`))
    check('the page has no errors of its own', tab.problems.length === 0, tab.problems.join('\n'))
    await tab.close()
  }

  async function useLarge({ say, check, until }) {
    say('\nodd and large data')
    const tab = await open(24903, 'http://localhost:24902')
    await until('100,000 rows are shown in parts', () => tab.run(`document.getElementById('range').textContent === 'Rows 1 to 100 of 100,000' && document.querySelector('tbody').rows.length === 100`))
    await tab.click(button('Next'))
    await until('the next part is shown', () => tab.run(`${text(0, 'name')} === 'Row 100'`))
    const from = performance.now()
    await tab.click(`${cell(0, 'n')}.firstChild`)
    await tab.type('7')
    await tab.key('Enter')
    await until('a row there can be edited', () => tab.run(`${text(0, 'n')} === '7' && !document.querySelector('.editing')`))
    say(`info   that took ${Math.round(performance.now() - from)} ms`)
    await tab.run(`location.hash = '#/odd'`)
    await until('rows that no address leads to cannot be edited, and say why', () => tab.run(`JSON.stringify([...document.querySelector('tbody').rows].map(r => r.querySelector('.tools button').disabled)) === '[false,true,true,true,true,true,false]'`))
    await tab.picture('odd')
    await tab.click(`document.querySelector('tbody').rows[6].querySelector('.danger')`)
    await tab.click(`document.getElementById('save')`)
    await until('a row with an odd ID can be deleted', () => tab.run(`document.querySelector('tbody').rows.length === 6`))
    await tab.run(`location.hash = '#/'`)
    await until('a resource without a name does not break the page', () => tab.run(`document.querySelectorAll('nav a')[2].textContent.startsWith('(no name)')`))
    await until('and the page says why it cannot be opened', () => tab.run(`document.getElementById('note').textContent.startsWith('No address can lead')`))
    await wait(100)
    check('without an error message', await tab.run(`document.getElementById('message').hidden`), await tab.run(`document.getElementById('message-text').textContent`))
    check('the page has no errors of its own here', tab.problems.length === 0, tab.problems.join('\n'))
    await tab.close()
  }

  async function useReadOnly({ say, check, until }) {
    const tab = await open(24903, 'http://localhost:24904')
    say('\nread-only and slow')
    await until('the page does not wait for --delay', () => tab.run(`${text(0, 'name')} === 'Shoes'`), 2500)
    check('it says that it is read-only', await tab.run(`document.getElementById('live').textContent === 'Live, read-only'`))
    const quiet = `!document.querySelector('td button') && !(${button('Add row')}) && !(${button('Edit')})`
    check('there is nothing to edit, add or delete', await tab.run(quiet))
    check('numbers are still on the right', await tab.run(`getComputedStyle(${cell(0, 'price')}.firstChild).textAlign === 'right'`))
    await tab.picture('read-only')
    await tab.run(`location.hash = '#/profile'`)
    await until('the same for an object', () => tab.run(`document.querySelector('tbody').rows[0]?.cells[0].textContent === 'name' && ${quiet}`))
    await tab.run(`location.hash = '#/orders'`)
    await until('an empty list does not ask for rows', () => tab.run(`document.getElementById('note').textContent === 'No rows yet.'`))
    await tab.click(button('Send'))
    await until('a request that is tried out does wait', () => tab.run(`document.getElementById('answer-status').textContent.startsWith('200')`))
    check('  for 3 seconds', await tab.run(`parseInt(document.getElementById('answer-status').textContent.split(' in ')[1]) >= 3000`))
    check('the page has no errors of its own here', tab.problems.length === 0, tab.problems.join('\n'))
    await tab.close()
  }

  async function useLostConnection({ say, until }) {
    say('\na connection that is lost')
    const tab = await open(24903, 'http://localhost:24904')
    await until('the page is live', () => tab.run(`document.getElementById('live').textContent.startsWith('Live')`))
    // The next question gets no answer at all, as when a phone leaves the Wi-Fi.
    await tab.run(`{ const real = window.fetch; let lost = false; window.fetch = (address, options) => lost ? real(address, options) : new Promise((_, fail) => { lost = true; options.signal?.addEventListener('abort', () => fail(options.signal.reason)) }) }`)
    await until('the page notices it', () => tab.run(`document.getElementById('live').textContent === 'Not connected'`), 9000)
    await until('and goes on when it is back', () => tab.run(`document.getElementById('live').textContent.startsWith('Live')`))
  }

  const looks = async ({ say, check, until }) => {
    say('\nother screens')
    for (const [name, size] of [['dark', { dark: true }], ['medium', { width: 1000 }], ['phone', { width: 390, height: 800 }]]) {
      const tab = await open(24903, url, size)
      await until(`${name} is shown`, () => tab.run(`${text(0, 'name')} === 'From the app'`))
      check(`  nothing is wider than the screen`, await tab.run(`document.documentElement.scrollWidth <= innerWidth`))
      await tab.picture(name)
      await tab.close()
    }
  }

  const run = async test => { const one = part(); try { await test(one) } catch (error) { if (error !== STOP) { failed++; one.say(error.stack) } } one.print() }
  await Promise.all([run(use), run(useLarge), run(useReadOnly), run(useLostConnection)])
  await run(looks)
} catch (error) {
  failed++
  console.log(error)
} finally {
  for (const child of running) child.kill()
  await wait(500)
  fs.rmSync(folder, { recursive: true, maxRetries: 10, retryDelay: 200 })
}
console.log(failed ? `\n${failed} wrong` : '\nAll right')
process.exitCode = failed ? 1 : 0
