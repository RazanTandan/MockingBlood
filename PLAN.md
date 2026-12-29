# Mockingblood plan

Phase 0 findings and the proposed design. Measured on 2026-12-29 on Windows 11 with Blood 0.0.25 and Node 24.12.
The Phase 0 experiments were throwaway and are not in this project. The recorded requests are.

## Summary

- **Go ahead, with a changed pitch.** No tool I found does the whole idea in one command. The data page is the only part nobody else has.
- **json-server 2.0 drops `db.json`.** It reads an SQL file instead. People who like `db.json` will need somewhere to go.
- **`jsonsrv` already covers most of the other reasons to switch.** IDEA.md does not mention it. See section 2.
- **Blood can do everything version 1 needs.** I tested the risky parts.

## Decisions for you

Approving the plan approves these, unless you say otherwise.

| # | Question | Recommendation |
|---|---|---|
| 1 | Continue, now that `jsonsrv` exists? | Yes, and lead with the data page everywhere |
| 2 | Copy json-server's mistakes too? | No. Differ on purpose in the cases in section 4, and list them in the README |
| 3 | Which websites may use the API? | Only pages on this computer, unless allowed with `--allow-origin` (section 6) |
| 4 | Which Blood version? | 0.0.25 |

## 1. The version we compare with

**json-server 1.0.0-beta.15**, released 2026-03-23. It is still what `npx json-server` installs.

2.0.0-rc.3 (2026-12-18) is a different product. According to its README, it reads `seed.sql` or an SQLite file, needs Node 26.10,
and has no `db.json`, no single-object routes such as `/profile`, and no `_page` or `_sort`. So the 1.0 beta is probably close to final.

## 2. Has anyone built this already?

| Tool | Same `db.json`, one command | Page to edit the data | Notes |
|---|---|---|---|
| [jsonsrv](https://github.com/PandaPanY/jsonsrv) (Go, November 2026, 0 stars) | **Yes** | **No**, only a list of resources | One 7.5 MB program, `--delay`, `--read-only`, safe saving, tested against 1.0.0-beta.15 |
| [bloodmock](https://github.com/fondpeacecrazy/bloodmock) (Blood) | No, you write each route | Edits routes, not data | Imports OpenAPI and HAR, simulates faults |
| [json-gui](https://github.com/simoneldevig/json-gui) (last change 2023) | No, it has its own folder and models | Edits models, which generate the data | Built on json-server 0.16. Generating overwrites data your app posted |
| [Mockoon](https://mockoon.com) | No, it has its own file format | Yes, in the desktop app | Does far more: rules, templates, proxy, recording. The data lives in memory while it runs |
| [angular-json-server](https://github.com/robinabdullah/angular-json-server) | No: clone it, then start two programs | Yes | A page for json-server, 0 stars |
| [yRest](https://github.com/aggiovato/yRest) | No, it reads YAML | Not mentioned in its README | Needs Node |

**How sure is this?** I judged all of these from their documentation and source code. I did not run them.

**What it means:** "no Node", `--delay` and `--read-only` are no longer special. The page is. We also differ from `jsonsrv` by not letting
every website read and change your data, and by leaving the rest of your file untouched when saving.

**The name:** no npm package, GitHub repository or GitHub account is called `mockingblood`. Check again before publishing.

## 3. What json-server really does

All 153 requests, with status codes, headers and bodies, are in
[compare/recorded/json-server-1.0.0-beta.15.json](compare/recorded/json-server-1.0.0-beta.15.json). The main points:

| Case | Answer |
|---|---|
| Missing ID or unknown resource, any method | 404 `{ "error": "Not Found" }` |
| `POST` | 201 and the new row. **The ID you send is ignored** and a new 11-character one is made, so duplicates cannot happen |
| `POST` with an empty body | 201, a row with only an ID |
| `POST`, `PUT` or `PATCH` with bad JSON | **500**, plain text |
| A body that is a list, text or `null` | 400 `{ "error": "Body must be a JSON object" }` |
| `PUT`, `PATCH` | 200 and the row. The ID cannot be changed. `PATCH` replaces nested objects, it does not merge them |
| `DELETE` | 200 and the deleted row |
| Any `Content-Type` | The body is read as JSON |
| Number IDs in the file | Turned into strings. Rows with no ID get one |
| A plain value, such as `"version": 3` | `GET /version` answers `3` |
| `/products/`, `/products/%31` | Work |
| Filter on a field no row has | Empty list. This includes old options such as `_limit` and `q` |
| Unknown operator, `price:foo=1` | Ignored |
| Same filter twice | The last one wins |
| `price_gt=40` (old style) | Still works |
| `_sort` | Numbers by size. Text by letters first, then accents, then small before capital. Rows without the field go last, or first with `-` |
| `_page` too high or too low | The nearest real page |
| `_page=abc` | The plain list |
| `_per_page` | 10 when missing or not a number, at least 1 |

### Problems I found in it

- **It can lose data.** I sent 100 `POST`s one after another, 0 to 2 ms apart, in 10 runs. All were answered 201, but 7 runs kept
  only 96 to 99 rows. With 5 ms or more between them, or all sent at once, nothing was lost.
- **It overwrites a file you are fixing.** With a mistake in `db.json`, it keeps serving the old data, as we want to.
  But the next write replaces the file and your unfinished edit is gone.
- **Its first save rewrites the file:** new layout, an added `$schema` line, `1.0` becomes `1`, and `12345678901234567890` becomes `12345678901234567000`.
- **An example from its own README finds nothing:** `/products?id:in=1,3`, and also `/products?id=1`.

## 4. Where we differ on purpose

Everything else follows the recording, and the comparison tests hold us to it.

| # | Case | json-server | Mockingblood |
|---|---|---|---|
| 1 | Filters on `id` | Find nothing for IDs that look like numbers | Work as its README says |
| 2 | Bad JSON | 500, plain text | 400, JSON, with the line |
| 3 | Large and exact numbers | Changed | Kept |
| 4 | Saving | Rewrites the whole file | Changes only the edited row |
| 5 | Writing while `db.json` has a mistake | Overwrites the file | 503 with the line of the mistake |
| 6 | Other websites | All allowed | Only this computer by default |
| 7 | Odd addresses: `/__proto__`, `/constructor`, `?maker[name]=sam` | 200 or 500 | 404, or 400 for the filter |
| 8 | `ETag` headers and 304 answers | Sent | Left out of version 1 |
| 9 | A list of plain values, such as `[1, "two"]` | Stops at start | Served as it is (found in Phase 1) |
| 10 | A change sent a few milliseconds after another | Sometimes lost, although it answered 200 or 201 | Always kept |
| 11 | A filter on a nested field, for rows where the outer field is missing | The row passes: `maker.name=sam` also finds rows without a `maker` | The row does not pass, as with any other missing field (found in Phase 4) |
| 12 | Sorting a field that is `false`, `null`, empty or missing in several rows | Those rows come in reverse order, and further fields are ignored for them | They keep the file's order, and further fields count: numbers, text, `true`, `false`, empty text, `null`, missing |
| 13 | `_embed`, `_where` and `_dependent` | Work | 400 with a clear message, because version 1 does not have them. Ignoring them would give wrong data without a word |
| 14 | A broken percent code in a query, such as `name=%ZZ` | Finds nothing | 400 from Blood's `http` package, as plain text |

## 5. Can Blood do it?

| Question | Answer | How I know |
|---|---|---|
| Keep field order and exact numbers? | **Yes.** `std.json` keeps numbers as text | Test with `5.50`, `1.0`, `1E3` and a 20-digit number |
| Save only the edited row? | **Yes.** It reports where each value sits in the file | Replaced one row in a hand-formatted file. Every other byte stayed the same |
| Show the line of a mistake? | **Yes**, line and column | Test with a broken file |
| `--delay` without holding up others? | **Yes**, with the `http` package's worker pool | 64 requests delayed by 500 ms finished together in 524 ms. With 100 it took 1006 ms, because I used 64 workers |
| Writes in order? | **Yes**, behind one lock | 100 writes at once: all 100 saved, in 126 ms |
| Never a damaged file? | **Yes**, `write_atomic` writes a temporary file and swaps it in | Killed 12 times while writing: 0 damaged files. 289 reads by another program during 300 writes: 0 broken |
| A failed write leaves the file alone? | **Yes** | File locked by another program: answered 500, file unchanged |
| Program size | About 1 MB | The experiment, without the page |

Three things to handle ourselves:

- **Read-only files:** `write_atomic` replaces them without complaint. Check first.
- **Leftovers:** a kill during a write can leave a `.db.json.blood-tmp-…` file. Delete ours at start.
- **Crashes:** a runtime trap, such as an index out of range, stops the whole server. Never use trapping operations on request data.

**Blood version: 0.0.25.** It works here and Scarlit uses it. 0.0.26 came out on 2026-12-28 with many breaking changes, and one of
them changes what a pattern means without an error. The first release stays on 0.0.25, which everything was tested with. Moving is a job of its own.

## 6. Design

```
your app  -- HTTP -->  API routes  --\
                                      store (one lock)  <-->  db.json
browser   -- HTTP -->  data page   --/
```

- **Store:** keeps the file's text and the parsed data. To write, it takes the lock, replaces only the values that changed, checks that the
  result is still valid JSON, saves it, and only then answers. If saving fails, the data stays as it was.
- **Saving:** a temporary file next to `db.json` is written, flushed to the disk and then put in its place. Flushing costs about 8 ms for
  each change, but without it a power cut could leave an empty file.
- **Edits made outside:** the store compares the file's size and time before each request and again right before each save, as Scarlit does.
  Two edits within a few milliseconds can get the same time, so for a file less than 2 seconds old it compares the content too. No background watcher.
- **Requests:** they run on the worker pool, so a delayed one does not hold up the rest.
- **Our own addresses:** the page is at `/`, and everything else of ours is under `/__mockingblood/`. A resource with that name gets a clear error at start.
- **The page:** HTML, CSS and JavaScript built into the program, with no outside libraries. Data is shown with `textContent` and `value` only.
  The browser is told to run nothing but our own script and to never show the page inside another website.
- **Numbers on the page:** JavaScript would turn `5.50` into `5.5` and damage long numbers, so the page keeps every number as text.
- **Live:** the page asks once a second whether the data changed (`/__mockingblood/state`), and draws only the cells that did.
- **Saving from the page:** it uses the same API as your app, and sends only the fields that changed.

### Who may use the API

- Pages on `localhost`, `127.0.0.1` and `[::1]`, on any port, may read and write. Every request from another website gets 403. Allow others with `--allow-origin https://example.com`.
- **Writes from any other website are refused with 403.** CORS headers alone are not enough: a page can send a simple `POST` without asking first.
- Requests whose `Host` is not this computer are refused. This stops a website from pointing its own domain at 127.0.0.1.
  `10.0.2.2` also counts as this computer, because apps in the Android emulator use it.
- Programs that send no `Origin`, such as curl and mobile apps, work as usual.
- **Students will hit this one:** a page opened by double-clicking an HTML file sends `Origin: null`, and so can a hostile page. It is refused by default,
  and the message says to use `--allow-origin null`. The terminal says it too, once for each website, because browsers hide the answer from the page.
- `--host 0.0.0.0` opens the API to the network, for testing on a phone. It prints a warning and the addresses to use.
  Then requests to any address in numbers are answered, but still not to names, because only a name can be pointed at this computer by a website.
  Pages opened from the same address in numbers, on any port, may use the API too.
- `--read-only` answers 403 to every change, and the page shows nothing to edit.
- `--delay` makes answers with data wait, up to 30 seconds, but not the page itself or what it loads and saves.

### Limits

1 MB for a request and 20 MB for `db.json`, each with a clear message. A request over 8 MB is not read, and gets only a short 413 from Blood's `http` package.

### File layout

```
mockingblood/
  workspace.blood, package.lock     Blood 0.0.25 and http, pinned
  app/
    package.blood
    main.blood       options and start
    server.blood     routes and answers
    guard.blood      which hosts and websites are allowed
    data.blood       reading the JSON, IDs, and finding what an address names
    store.blood      the data, the lock, loading and saving
    edit.blood       changing only what is needed in the file's text
    query.blood      filters, sorting and pages
    page.blood       the data page: HTML and styles
    page_script.blood  the data page: its script
    *_tests.blood    tests next to each file
  compare/
    recorded/        json-server's answers
    replay.mjs       sends the same requests to Mockingblood and lists differences
    saving.mjs       tries to damage a db.json: many writes, kills, locks, edits by others
    page.mjs         uses the data page in a real browser
    options.mjs      checks --delay, --read-only, --host and --allow-origin
    npm.mjs          installs the npm package in a new folder and tries it
  npm/               the npm package: package.json and run.mjs, which starts the right program
  tools/
    build-windows.ps1  the Windows build for the release
    build-linux.sh   the Linux build for the release
    pack-npm.mjs     makes the npm package from the built programs
    make-logo.mjs    draws docs/logo.svg and the tab icon
    demo-video/      records docs/demo.mp4 and docs/demo.gif with the real program
  docs/              the logo, the video and the pictures for the README
  .github/workflows/
    ci.yml           all checks, for each push
    release.yml      builds and tests on Windows, Linux and macOS, and makes the files of a release
  examples/db.json
```

The scripts in `compare/` need Node, but only for development. Mockingblood itself does not.
They use ports between 24500 and 24904. Linux gives ports from 32768 up to outgoing connections, so a test server there can find its port taken.

## 7. Phases

**Phase 1 is done** (2026-12-29). `node compare/replay.mjs` compares 59 recorded `GET`, `HEAD` and `OPTIONS` requests:
55 the same, 4 different on purpose, 0 by mistake. Until later phases, `/` is a plain list of the resources, and filters are ignored.

Limit found: an ID that starts or ends with a slash, or has two in a row, cannot be reached by its address, because Blood's router
refuses it with 400. One slash in the middle works, sent as `%2F`.

**Phase 2 is done** (2026-12-29). `replay.mjs` now compares 151 requests, changes included: 136 the same, 15 different on purpose, 0 by
mistake. It also compares the file at the end of each of its 15 groups. `node compare/saving.mjs` checks the promises about saving.

Limits found:

- Run one Mockingblood for each file. Two on the same file never damage it, but with 200 writes at once, up to 2 confirmed ones were lost.
- A file that lies elsewhere and is reached through a link should stay a link. Windows did not allow making one here, so this is untested.
- With 100,000 rows (8 MB), one change takes about 0.3 seconds. Small files take about 10 ms.

**Phase 3 is done** (2026-12-29). `node compare/page.mjs` adds, edits and deletes products in headless Chrome or Edge with real clicks and
keys, and checks both `db.json` and what an app gets on its next request.

Limits found:

- Rows that no address leads to can be seen but not edited, and the page says why: a second row with the same ID, or an ID such as `..` or `a//b`.
- The page does not edit single values, such as `"version": 3`. json-server's API cannot change them either without turning them into objects.
- Not tested in Firefox or Safari.

**Phase 4 is done** (2026-12-29). `replay.mjs` now compares 489 requests, of which about 330 are filters, sorting and pages: 414 the same,
75 different on purpose, 0 by mistake. Queries with other rows on purpose are listed there with the exact rows. `node compare/options.mjs`
checks the options. The program now opens the page in the browser, unless `--no-browser` is given.

With 100,000 rows, a filter takes about 20 ms and sorting by text about 0.1 to 0.2 seconds.

Mistakes found in the page from Phase 3, now fixed and tested:

- When the app added a new field while someone was typing in a cell, the page closed the cell after a second and saved the half-typed text.
- A form opened right after another was saved could start with old values, and removing a field could then undo a newer change.
- Pressing Enter in one cell and quickly clicking another closed the second one again.

Limits found:

- `--host 0.0.0.0` was not tried with a real phone. Windows asks about its firewall the first time, and that is for you to answer.
  The rules for it have tests, and `options.mjs` tries `--host` with another address of this computer.
- Text is sorted like JavaScript does it in English for Latin letters. Other scripts go by character code.
- With `--delay`, more than 190 requests at once wait in line. Changes are saved one after another, about 8 ms each.

**Phase 5 is done** (2026-12-29), except for npm, which needs a login. 0.1.0 was published without files, because GitHub had no Mac free. 0.1.1 takes its place. From an empty npm cache to the first answer takes about 1 second, and from
the downloaded zip under half a second, without the time to download and to read.

How a release is made:

1. Set the version in `npm/package.json`, `app/package.blood` and `app/main.blood`. `pack-npm.mjs` stops if they differ.
2. Say what is new in `docs/release-notes.md`, and push a tag such as `v0.1.1`. `release.yml` builds and tests everything, and then publishes the
   release with its files. If GitHub has no Mac free, the run stops after 15 minutes. Start its failed jobs again.
3. Download `mockingblood-<version>.tgz` from the release and run `npm publish` with it. The workflow does not do this, so it needs no npm password.

Found while preparing it, and solved:

- A normal Windows build needs `VCRUNTIME140.dll`, which a fresh Windows does not have. `build-windows.ps1` builds it in.
- Blood uses instructions that processors from before about 2013 do not have. The release builds for Windows and Linux use `BLOOD_CPU=generic`.
- Blood links Linux programs in a way that needs glibc 2.36, so the first build did not start on Ubuntu 22.04. The trial of the npm package on
  GitHub caught it. `build-linux.sh` turns that off, and stops if the program needs anything newer than 2.34.
- On the page, columns changed their width while a number was being edited. They now stay as they are, and `page.mjs` checks it.

Limits found:

- macOS can only be tested by the workflow on GitHub. Everything passes there, except that the data page was not tried in a browser.
- The programs are not signed. Windows and macOS may warn about them. Signing costs money each year.
- Linux needs glibc 2.34 or newer, so Alpine does not work. There is no program for Linux on ARM or for Macs with an Intel processor.
- Not tried on a processor from before 2013. The built programs were only searched for the newer instructions.

**Bugs found after 0.1.0** (2026-12-29), now fixed and tested:

- With another app on the same port over IPv6, as many Node servers are, Mockingblood started anyway, and `localhost` showed the other app.
  Windows also allowed it next to an app on all addresses. It now asks first whether anyone answers there, and says to use another port.
  An app that starts after Mockingblood can still do this. Nothing tells us about it.
- A request over 1 MB, such as one with a photo in it, was refused without the headers a browser needs, so a page only saw a CORS error.
- When a request of the page got no answer at all, as when a phone leaves the Wi-Fi, the page stopped for good and still said "Live".
- Opening a list with a name that no address leads to showed a JavaScript error on the page.
- Numbers too large for JavaScript, such as `1e999`, counted as 0 in filters and sorting.
- The addresses printed at the start were wrong for names with a space or a slash.

About 25,000 random changes to files in random layouts were compared with a separate model of what should happen: 0 differences.

As in IDEA.md, with these additions:

| Phase | Added |
|---|---|
| 1. Read-only API | `git init`, `replay.mjs`, and the host and website checks from the start |
| 2. Changes and safe saving | Tests for the read-only file, the locked file, the killed program, and 100 quick writes in a row |
| 3. The data page | Nothing. It is the most important phase, so show it to people right after |
| 4. Filters, sorting, pages, options | `--allow-origin` and `--host` |
| 5. Release | Compare with `jsonsrv` in the README too, and look at Blood 0.0.26 or later |

## 8. Risks that changed

| Risk | What to do |
|---|---|
| `jsonsrv` adds an editing page | Reach Phase 3 quickly and show it early |
| The stricter website rule surprises people | The error says exactly which option to add |
| Changing only one row in the text is harder than rewriting the file | Test it with many odd layouts. If it proves too fragile, rewrite the whole file with order and numbers kept |
| macOS cannot be tested on this computer | Test it in CI, or leave macOS out of the first release |
