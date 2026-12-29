// Makes the npm package from the built programs.
//
//   node tools/pack-npm.mjs <folder>
//
// The folder holds the release files, such as mockingblood-windows-x86_64.zip. The package is put there too.
// Checks first that every place in the project says the same version.
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.join(import.meta.dirname, '..'), folder = path.resolve(process.argv[2] ?? 'dist')
const read = (...names) => fs.readFileSync(path.join(root, ...names), 'utf8')
const version = JSON.parse(read('npm', 'package.json')).version
const others = { 'app/package.blood': read('app', 'package.blood').match(/version: "(.+?)"/)?.[1], 'app/main.blood': read('app', 'main.blood').match(/VERSION: str = "(.+?)"/)?.[1] }
for (const [file, other] of Object.entries(others)) if (other !== version) throw new Error(`${file} says ${other}, but npm/package.json says ${version}`)

const PROGRAMS = { 'win32-x64': 'mockingblood-windows-x86_64.zip', 'linux-x64': 'mockingblood-linux-x86_64.tar.gz', 'darwin-arm64': 'mockingblood-macos-arm64.tar.gz' }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mockingblood-npm-'))
try {
  for (const name of ['package.json', 'run.mjs']) fs.copyFileSync(path.join(root, 'npm', name), path.join(work, name))
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(work, 'LICENSE'))
  // The npm website does not have the files that the README links to, so there the links go to GitHub.
  const github = 'RazanTandan/MockingBlood'
  fs.writeFileSync(path.join(work, 'README.md'), read('README.md')
    .replace(/( (?:src|srcset)=")(?!https?:)/g, `$1https://raw.githubusercontent.com/${github}/main/`)
    .replace(/(!\[[^\]]*\]\()(?!https?:|#)/g, `$1https://raw.githubusercontent.com/${github}/main/`)
    .replace(/(?<!!\[[^\]]*)(\]\()(?!https?:|#)/g, `$1https://github.com/${github}/blob/main/`))
  for (const [system, archive] of Object.entries(PROGRAMS)) {
    const file = path.join(folder, archive), to = path.join(work, 'programs', system)
    if (!fs.existsSync(file)) { if (process.argv.includes('--partly')) continue; throw new Error(`${file} is missing`) }
    fs.mkdirSync(to, { recursive: true })
    const program = system.startsWith('win32') ? 'mockingblood.exe' : 'mockingblood'
    if (archive.endsWith('.zip') && process.platform !== 'win32') execFileSync('unzip', ['-q', '-j', file, `mockingblood/${program}`, '-d', to])
    // Windows has its own tar, which also reads zip files. The one from Git does not.
    else execFileSync(process.platform === 'win32' ? 'C:/Windows/System32/tar.exe' : 'tar', ['-xf', file, '-C', to, '--strip-components', '1', `mockingblood/${program}`])
    fs.chmodSync(path.join(to, program), 0o755)
  }
  execSync(`npm pack --pack-destination "${folder}"`, { cwd: work, stdio: 'inherit' })
} finally { fs.rmSync(work, { recursive: true, force: true }) }
