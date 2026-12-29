# Mockingblood: a full mock API from one JSON file

> A mock REST API with a page to edit your data. One small program, written in Blood.
> Inspired by [json-server](https://github.com/typicode/json-server), not affiliated with it.
> Before publishing, check that the name is still free on GitHub and npm.

## Instructions for Claude Code

1. Read this whole file first. Then create a short `CLAUDE.md` that says:
   - read `IDEA.md`, and `PLAN.md` once it exists, at the start of every session
   - never start a phase without my approval
   - check Blood's docs instead of guessing syntax
   - run `blood check` and `blood test` after each change
   - the Windows setup step from `D:\projects\scarlit\CLAUDE.md`, copied across
2. **Do not write project code until I approve the plan.** Do Phase 0, report, and wait.
3. Stop at the end of every phase, show me what works, and wait for my approval.
4. For Blood, use `blood guide`, `blood guide std` and https://github.com/anomalyco/blood, in that order.
5. My project Scarlit is in `D:\projects\scarlit`. Reuse ideas and code from it, but do not change that folder.
6. Write everything from json-server's documented behaviour. Do not copy its code.
7. If something here is impossible or a bad idea, say so and suggest an alternative.

## The idea

You write `db.json`:

```json
{
  "products": [
    { "id": "1", "name": "Shoes", "price": 50 },
    { "id": "2", "name": "Bag", "price": 30 }
  ],
  "profile": { "name": "My shop" }
}
```

You run `mockingblood db.json`. You get:
- a working API at `http://localhost:3000/products`
- a page where you can see your data as tables, edit it and try requests

**Users:** front-end and mobile developers, students, teachers, and anyone who needs a fake backend quickly.

## Why switch from json-server?

json-server is very popular and still gets beta releases, so being written in Blood is not a reason to switch. These are:

1. **A page to view and edit the data.** This is the main one, and it is the demo.
2. **The useful options that json-server 1.0 removed:** slow responses (`--delay`) and read-only mode (`--read-only`).
3. **One small program.** No Node.js needed.
4. **The same `db.json` and the same addresses,** so trying it takes a minute.

Other tools to know: `json-gui` (a beta interface for json-server), Mockoon (a full desktop app for mock APIs) and `bloodmock` (a mock server in Blood). Stay simpler than Mockoon and `bloodmock`: one file, one command, no setup.

## Version 1 scope

Follow the **json-server 1.0 beta** rules, not 0.17. Write down the exact version compared in `PLAN.md`.

### Routes

| Data in `db.json` | Routes |
|---|---|
| A list, such as `products` | `GET /products`, `GET /products/:id`, `POST /products`, `PUT`, `PATCH` and `DELETE /products/:id` |
| A single object, such as `profile` | `GET`, `PUT` and `PATCH /profile` |

IDs are strings, and are created when missing.

### Queries

| Feature | Example |
|---|---|
| Filter | `/products?price:gt=40` (also `lt`, `lte`, `gte`, `eq`, `ne`, `in`, `contains`, `startsWith`, `endsWith`) |
| Nested field | `/posts?author.name:eq=sam` |
| Sort | `/products?_sort=-price,name` |
| Pages | `/products?_page=1&_per_page=10` |

### Command

```
mockingblood db.json [--port 3000] [--delay 500] [--read-only] [--no-browser]
```

### The page (at `/`)

- A list of the resources, and a table for each one
- Add, edit and delete rows, with changes saved to `db.json`
- A small "try it" box: pick a request, send it and see the answer
- A copy button for the address and a `fetch` example

### Files

- Edits made to `db.json` in a code editor show up without a restart.
- If the file has a mistake, show the line, keep serving the last good data, and do not overwrite the file.

### Later, not in version 1

`_embed`, `_where`, `_dependent`, JSON5 files, static files, custom routes, sample data, sign-in, OpenAPI, cloud hosting.

The README must list what is supported and what is not. Do not call it a "drop-in replacement" until the comparison tests prove it.

## Suggested design (confirm in Phase 0)

```
your app  -- HTTP -->  API routes  --\
                                      store (data in memory)  <-->  db.json
browser   -- HTTP -->  data page   --/
```

- **Store:** the only part that changes data. All writes go through it, one at a time.
- **Query:** pure functions for filtering, sorting and pages. Easy to test.
- **API and page:** both use the same store, so they always agree.

**Look at these Scarlit files first:** `cli/server.blood` (routes and local-only checks), `cli/watch.blood` (noticing changed files), `cli/main.blood` (command options) and `cli/assets.blood` (page, tables and styles).

**A name clash to solve:** json-server users may have a resource called anything, so keep our own addresses under one unusual prefix, such as `/__mockingblood/`.

## Safety rules

- **Never damage `db.json`.** Write to a temporary file, then swap it in. Test what happens when a write fails halfway.
- Keep the order of fields and the exact numbers, so saving does not create messy Git changes.
- Listen on `127.0.0.1` by default. Reaching it from a phone needs an explicit `--host` option, with a warning.
- **Decide the cross-site rule in Phase 0.** Front-end apps run on another port, so they need CORS. But allowing every website would let any page you visit read or change your data. Suggested default: allow `localhost` and `127.0.0.1` on any port, with an option to allow more.
- Show all data as text on the page, never as HTML.
- Set a size limit for requests and for `db.json`, with a clear message.
- Do not depend on Blood's TLS or cryptography. They are unaudited.

## Phases

### Phase 0: Research and plan (no project code)

Throwaway experiments are fine.

- [ ] Run the real json-server 1.0 beta. Record the exact answers, status codes and headers for about 30 requests, including mistakes: a missing ID, bad JSON, an unknown resource, a duplicate ID.
- [ ] Try `bloodmock`, `json-gui` and Mockoon. What do they do better? **If one already gives you this idea in one command, say so and stop.**
- [ ] Can Blood's JSON keep field order and exact numbers when saving?
- [ ] How does the server handle several requests at once, and how do writes stay in order? `--delay` must not hold up other requests.
- [ ] Which Blood version do we pin, and does it work on this computer?
- [ ] Is the name free on GitHub and npm?

**Deliver:** `PLAN.md` with the answers, the recorded requests and the file layout. **Then stop for my approval.**

### Phase 1: Read-only API

`GET` for lists, single items and objects.

**Done when:** the recorded `GET` answers match json-server's.

### Phase 2: Changes and safe saving

`POST`, `PUT`, `PATCH`, `DELETE`, and noticing edits to the file.

**Done when:** 100 writes sent at once all end up in a valid `db.json`, and a failed write leaves the old file untouched.

### Phase 3: The data page

**Done when:** I can add, edit and delete a product on the page, and my app sees the change on its next request.

**Good moment to share an early demo.**

### Phase 4: Filters, sorting, pages and options

**Done when:** the recorded query answers match json-server's, and `--delay` and `--read-only` work.

### Phase 5: Release

- Downloads for Windows and Linux, and macOS if it can be tested
- An npm package, so `npx mockingblood db.json` works
- README that opens with a 20-second video of the data page
- An honest comparison table with json-server
- MIT licence, unless I choose another
- CI running `blood check`, `blood test` and the comparison tests

**Done when:** someone new goes from the README to a working API in under 1 minute.

## Known risks

| Risk | What to do |
|---|---|
| People see no reason to switch | Lead with the data page, not with Blood |
| Small differences from json-server break apps | Compare against recorded answers in tests |
| `db.json` gets damaged | Safe saving, tested early in Phase 2 |
| json-server 1.0 is still a beta and may change | Write down the version we compare with |
| Blood updates break the build | Pin the version |
| Scope grows | Anything under "Later" needs my approval first |

## First message to use

> Read IDEA.md. Create CLAUDE.md as it describes, then do Phase 0 only: answer the questions, write PLAN.md, and stop for my approval.
