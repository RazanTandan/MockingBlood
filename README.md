<div align="center">

<img src="docs/logo.svg" width="128" height="128" alt="The Mockingblood logo: a pixel bird shaped like a drop of blood, with three rows of data as its wing">

# Mockingblood

**A mock REST API from one JSON file, with a page to see and edit your data.**

[![CI](https://github.com/RazanTandan/MockingBlood/actions/workflows/ci.yml/badge.svg)](https://github.com/RazanTandan/MockingBlood/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/RazanTandan/MockingBlood?color=d4232b)](https://github.com/RazanTandan/MockingBlood/releases/latest)
![Windows, Linux and macOS](https://img.shields.io/badge/runs_on-Windows_%C2%B7_Linux_%C2%B7_macOS-ff9a3c)
[![License: MIT](https://img.shields.io/badge/license-MIT-2b100d)](LICENSE)

[Quick start](#quick-start) · [The data page](#the-data-page) · [API](#the-api) · [Options](#options) · [Compared with json-server](#compared-with-json-server) · [Good to know](#good-to-know)

<img src="docs/demo.gif" alt="Changing a price on the data page: the app shows it on its next request, and db.json has it too">

<sub>Change a price on the page. Your app gets it on its next request, and `db.json` has it too. [Watch the 18-second video](docs/demo.mp4).</sub>

</div>

## Quick start

**1.** Save this as `db.json`:

```json
{
  "products": [
    { "id": "1", "name": "Shoes", "price": 50 },
    { "id": "2", "name": "Bag", "price": 30 }
  ],
  "profile": { "name": "My shop" }
}
```

**2.** Start it in the same folder:

```sh
npx mockingblood db.json
```

**3.** The data page opens in your browser, and your app can use the API right away:

```js
const response = await fetch("http://localhost:3000/products")
const products = await response.json()
```

That's all. Changes from your app and from the page are saved in `db.json`, and changes you make in your editor show up without a restart.

### Without Node.js

Mockingblood is one small program. Get it from the [latest release](https://github.com/RazanTandan/MockingBlood/releases/latest), unpack it, and run it in that folder:

| | File | Start it with |
|---|---|---|
| **Windows** 10 and 11 | `mockingblood-windows-x86_64.zip` | `.\mockingblood.exe db.json` |
| **Linux** with glibc 2.34 or newer, such as Ubuntu 22.04 | `mockingblood-linux-x86_64.tar.gz` | `./mockingblood db.json` |
| **Mac** with Apple silicon, macOS 15 or newer | `mockingblood-macos-arm64.tar.gz` | `./mockingblood db.json` |

> [!NOTE]
> The programs are not signed, so Windows or macOS may warn you the first time. On a Mac, `xattr -d com.apple.quarantine mockingblood` allows it.

## The data page

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/page-dark.png">
  <img src="docs/page-light.png" alt="The data page: a list of resources, a table of products with prices, and a panel to try a request">
</picture>

- **Edit like a spreadsheet.** Click a cell, type, press Enter. Add, edit and delete rows without touching the JSON.
- **Always current.** Changes from your app show up on the page within about a second.
- **Try requests** and copy the code for your app.
- **Careful with your file.** Only the row you edit changes. The order of fields and numbers like `5.50` stay as they are, so Git shows small, clean changes.

## The API

<table>
<tr><th>A list, such as <code>products</code></th><th>An object, such as <code>profile</code></th></tr>
<tr><td valign="top">

```
GET    /products
GET    /products/1
POST   /products
PUT    /products/1
PATCH  /products/1
DELETE /products/1
```

</td><td valign="top">

```
GET    /profile
PUT    /profile
PATCH  /profile
```

</td></tr>
</table>

IDs are text. `POST` always makes a new one. A row without an ID in the file gets one.

### Filters, sorting and pages

| What | Example |
|---|---|
| Equal | `/products?name=Bag` |
| Compare | `/products?price:gt=40` (also `gte`, `lt`, `lte`, `eq`, `ne`) |
| One of several | `/products?id:in=1,2` |
| Search in text | `/products?name:contains=sho` (also `startsWith`, `endsWith`) |
| Nested field | `/posts?author.name:eq=sam` |
| Sort | `/products?_sort=-price,name` (`-` means from high to low) |
| Pages | `/products?_page=1&_per_page=10` |

## Options

```sh
mockingblood db.json --delay 800 --read-only
```

| Option | What it does |
|---|---|
| `--port <number>` | Port to serve on. 3000 unless given |
| `--delay <milliseconds>` | Waits before every answer, to try out slow connections |
| `--read-only` | Refuses every change |
| `--no-browser` | Does not open the page in the browser |
| `--host <address>` | Address to serve on. `0.0.0.0` lets phones and other computers on your network use the API. `127.0.0.1` unless given |
| `--allow-origin <origin>` | Lets pages of this website use the API, such as `https://example.com`. Can be given more than once |

## Compared with json-server

Mockingblood is inspired by [json-server](https://github.com/typicode/json-server), and not affiliated with it. It uses the same `db.json`
and the same addresses. This compares it with json-server 1.0.0-beta.15, which `npx json-server` installs.

| | Mockingblood | json-server 1.0 beta |
|---|---|---|
| Page to see and edit the data | ✅ | ❌ |
| Slow answers and read-only mode | ✅ | ❌ Removed in 1.0 |
| Works without Node.js | ✅ Only `npx` needs it | ❌ Needs 22.12 or newer |
| Saving | ✅ Changes only the edited row, keeps `5.50` | Rewrites the whole file, `5.50` becomes `5.5` |
| Mistake in `db.json` while it runs | ✅ Never overwrites your file | The next change overwrites your file |
| Which websites may use the API | Only pages on your computer, unless you allow more | All |
| Filters, sorting, pages | ✅ | ✅ |
| Related data (`_embed`), `_where`, `_dependent` | ❌ | ✅ |
| JSON5 files, static files | ❌ | ✅ |
| Maturity | New | ✅ Years of use by many people |

If you need related data in one request, or serve static files from the same address, stay with json-server.

<details>
<summary><b>Is it a drop-in replacement?</b> Not completely. See what differs</summary>

<br>

The tests send 489 recorded requests to Mockingblood: 414 get the same answer as from json-server, and 75 get a different one on purpose.
Most of those are odd cases, but some can matter:

- `/products?id=1` finds the product. json-server finds nothing for IDs that look like numbers.
- `maker.name=sam` does not return rows that have no `maker`. json-server returns them.
- Broken JSON gets a 400 that says where the mistake is, not a 500.
- Other websites get a 403, and the message says which option lets them in.
- What is not supported, such as `_embed`, gets a 400 instead of wrong data.

[PLAN.md](PLAN.md#4-where-we-differ-on-purpose) lists all of them.

</details>

<details>
<summary><b>Other tools</b> that may fit you better</summary>

<br>

- [jsonsrv](https://github.com/PandaPanY/jsonsrv) is also one program without Node.js, and supports more of json-server (`_embed`, `_where`, JSON5, the old 0.17 queries), but has no page to edit the data.
- [Mockoon](https://mockoon.com) is a desktop app that does far more, with its own file format.

</details>

**Not supported:** `_embed`, `_where`, `_dependent`, JSON5, static files, custom routes, made-up sample data, sign-in, OpenAPI and HTTPS.

## Good to know

> [!WARNING]
> Mockingblood is for development and learning, not for real data on the internet. There is no sign-in.

- **Your page gets a 403?** Pages on `localhost` always work. For an HTML file opened by double-clicking, add `--allow-origin null`,
  or better, serve the file from `localhost`.
- **On a phone,** start it with `--host 0.0.0.0` and use the address it prints. Everyone on your network can then change the data,
  unless you add `--read-only`. In the Android emulator, use `http://10.0.2.2:3000`, which needs no option.
- **Limits:** `db.json` can have up to 20 MB, and a request up to 1 MB.
- **One file, one Mockingblood.** Do not run two on the same `db.json`.

## How it is made

It is written in [Blood](https://github.com/anomalyco/blood), a young language that still changes often, so the version is pinned to 0.0.25.

```sh
blood pkg fetch
blood check
blood test
mkdir -p build && cd app && blood build --release -o ../build/mockingblood
```

<details>
<summary>The other tests</summary>

<br>

The scripts in [compare/](compare) check the built program and need Node.js:

| Script | What it does |
|---|---|
| `replay.mjs` | Compares the answers with json-server's recorded ones |
| `saving.mjs` | Tries to damage a `db.json`: kills, locks, many writes at once |
| `options.mjs` | Checks the options |
| `page.mjs` | Uses the data page in a real browser |
| `npm.mjs` | Installs the npm package and tries it |

</details>

---

<div align="center">

<sub>[MIT](LICENSE) · The bird and its flame-shaped sibling, [Scarlit](https://github.com/RazanTandan/scarlit), are both written in Blood.</sub>

</div>
