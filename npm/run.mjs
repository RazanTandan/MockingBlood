#!/usr/bin/env node
// Starts the mockingblood program for this computer. The programs are part of this package, so nothing is downloaded.
import { spawn } from 'node:child_process'
import { chmodSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const system = `${process.platform}-${process.arch}`
const file = fileURLToPath(new URL(`programs/${system}/mockingblood${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url))

function stop(message) {
  console.error(message)
  process.exit(1)
}

if (!existsSync(file)) {
  stop(`There is no mockingblood for ${system} yet, only for Windows and Linux (x64) and for Macs with Apple silicon.`)
}

function start(mayRepair) {
  const child = spawn(file, process.argv.slice(2), { stdio: 'inherit' })
  child.on('error', error => {
    if (error.code === 'EACCES' && mayRepair) {
      // Some tools unpack packages without the right to run what is inside.
      try { chmodSync(file, 0o755) } catch { stop(`This file may not be run: ${file}`) }
      return start(false)
    }
    if (error.code === 'ENOENT' && process.platform === 'linux') {
      stop('mockingblood needs a Linux with glibc 2.34 or newer, such as Ubuntu 22.04 or Debian 12. Alpine does not have it.')
    }
    stop(`mockingblood could not be started: ${error.message}`)
  })
  child.on('exit', (code, signal) => {
    if (signal) { process.removeAllListeners(signal); process.kill(process.pid, signal) } else process.exit(code)
  })
  // Ctrl+C reaches the program by itself. Other signals only reach this script.
  process.on('SIGINT', () => {})
  for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal))
}

start(true)
