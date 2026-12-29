// Checks the npm package: installs it in a new folder, starts it the way a user would, and stops it again.
//
//   node compare/npm.mjs <mockingblood-….tgz>
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tgz = path.resolve(process.argv[2]), port = 24890, windows = process.platform === 'win32'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-npm-'))
const wait = ms => new Promise(done => setTimeout(done, ms))
let failed = 0
const check = (what, right, more = '') => { if (!right) failed++; console.log(`${right ? 'ok    ' : 'WRONG '} ${what}${more === '' ? '' : `: ${more}`}`) }
const answers = async () => { try { return await (await fetch(`http://localhost:${port}/products/1`)).json() } catch { return null } }

try {
  fs.writeFileSync(path.join(folder, 'package.json'), '{ "private": true }')
  fs.writeFileSync(path.join(folder, 'db.json'), '{ "products": [ { "id": "1", "name": "Shoes" } ] }')
  execFileSync('npm', ['install', '--no-audit', '--no-fund', JSON.stringify(tgz)], { cwd: folder, stdio: 'inherit', shell: true })
  const version = JSON.parse(fs.readFileSync(path.join(folder, 'node_modules/mockingblood/package.json'))).version
  const said = execFileSync('npx', ['mockingblood', '--version'], { cwd: folder, shell: true, encoding: 'utf8' }).trim()
  check('the version is right', said === `mockingblood ${version}`, said)

  const script = path.join(folder, 'node_modules/mockingblood/run.mjs')
  const child = spawn(process.execPath, [script, 'db.json', '--port', String(port), '--no-browser'], { cwd: folder, stdio: 'ignore' })
  const ended = new Promise(done => child.once('exit', (code, signal) => done(signal ?? code)))
  let row = null
  for (let i = 0; i < 100 && !row; i++) { await wait(50); row = await answers() }
  check('it serves the data', row?.name === 'Shoes')
  if (windows) execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
  await ended
  await wait(300)
  check('stopping it stops the program too', await answers() === null)

  const wrong = spawn(process.execPath, [script, 'nothing.json'], { cwd: folder, stdio: ['ignore', 'ignore', 'pipe'] })
  let text = ''
  wrong.stderr.on('data', part => { text += part })
  const code = await new Promise(done => wrong.once('close', done))
  check('a mistake is reported', code === 1 && text.includes('does not exist'), JSON.stringify(text))
} finally { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }
console.log(failed ? `\n${failed} wrong` : '\nAll right')
process.exitCode = failed ? 1 : 0
