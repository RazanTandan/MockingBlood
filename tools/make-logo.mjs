// Draws the Mockingblood logo: a pixel bird in the shape of a drop of blood, with three rows of data as its wing.
// Same style as the Scarlit logo. Writes docs/logo.svg and the tab icon in app/page.blood.
//
//   node tools/make-logo.mjs
import fs from 'node:fs'

// One letter for each pixel, 16 x 16.
const BIRD = `
.........e......
........ee......
........ebe.....
.......ebbe.....
......ebbbbe....
ee...ebbbbbbe...
ebe..ebbbb#byy..
.ebeebbbbbbbyo..
.ebbbbbbbbbbbe..
..ebbyoooobbbe..
..ebbbbbbbbbbe..
...ebbyooobbbe..
...ebbbbbbbbbe..
....ebbyoobbe...
.....eeeeeee....
......o...o.....`.trim().split('\n')

const TILE = '#2b100d'
const COLOURS = { e: '#d4232b', b: '#ff4130', o: '#ff9a3c', y: '#ffd56b', '#': TILE }

// One path for each colour, joining pixels that sit side by side in a row.
const paths = {}
BIRD.forEach((row, y) => {
  for (const { 0: { length }, 1: letter, index } of row.matchAll(/([^.])\1*/g)) paths[letter] = (paths[letter] ?? '') + `M${index} ${y}h${length}v1h-${length}z`
})
const shapes = Object.entries(paths).map(([letter, d]) => `<path fill='${COLOURS[letter]}' d='${d}'/>`).join('')
// Single quotes, so that it fits in an HTML attribute.
const logo = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128' shape-rendering='crispEdges'><rect width='128' height='128' rx='28' fill='${TILE}'/><g transform='translate(20 20) scale(5.5)'>${shapes}</g></svg>`

fs.writeFileSync(new URL('../docs/logo.svg', import.meta.url), logo + '\n')
const page = new URL('../app/page.blood', import.meta.url), before = fs.readFileSync(page, 'utf8')
const icon = /<link rel="icon" href="[^"]*">/
if (!icon.test(before)) throw new Error('app/page.blood has no tab icon to replace')
fs.writeFileSync(page, before.replace(icon, () => `<link rel="icon" href="data:image/svg+xml,${logo.replaceAll('#', '%23')}">`))
