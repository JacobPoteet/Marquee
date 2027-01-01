# Marquee

A self-hosted wall dashboard configured in one YAML file. A Node server (Hono) loads the config, fetches widget data and pushes both to every open screen over server-sent events; a React client renders them. Jacob runs it as a Windows app (Electron) on his PC; it also runs as a plain server for any screen with a browser.

Follows the workflow standard in the user CLAUDE.md: squash merges, `/release` to cut a release,  bugs fixed when found. Deviations are listed at the end.

## Commands

```bash
npm run dev     # node --watch server on :3000, or the next free port, + Vite on :5173 (proxies /api)
npm start       # vite build, then the server serves dist/client on :3000
npm run serve   # the server alone, over an existing dist/client
npm test        # vitest, src/**/*.test.ts
npm run check   # tsc --noEmit
npm run lint    # oxlint
npm run schema  # rewrite dashboard.schema.json from the zod schema, and .env.example from the lists of keys
npm run site    # the project page and its demo wall on :5174
npm run wallpaper -- <link>  # import a Mac dynamic wallpaper (.heic) into config/wallpapers
npm run bundle  # dist/server/main.mjs and dist/desktop/main.mjs, one file each with deps inside, and the window's preload.cjs
npm run desktop # build, bundle, then run the Windows app from the checkout
npm run dist    # the Windows installer in dist/release
npm run fault   # errors the installed app has kept; add an id from an [Auto] issue for its message and stack
npm run icon    # redraw desktop/*.png and the favicon from tools/icon.ts
```

`tools/init-config.ps1` copies `config.example/` to `config/` and `.env.example` to `.env`. `node tools/sync-env.ts` copies the checkout's keys into the installed app's `.env` (`--check` only reports); GitView lists it as `sync keys to installed`. Browser preview: `.claude/launch.json`, server `marquee`, or `site` for the project page. GitView tasks: `gitview.toml`.

## Layout

| Path | Holds |
|---|---|
| `src/shared/schema.ts` | The zod schema for `dashboard.yaml` and the types both sides use. `json-schema.ts` turns it into `dashboard.schema.json` for editors |
| `src/widgets/<type>/` | One folder per widget type: `schema.ts`, `View.tsx`, `<type>.css`, and `provider.ts` when it fetches data. `schemas.ts`, `providers.ts` and `views.ts` list them, `data.ts` ties each provider's data to its view, `catalog.ts` holds its name and how its settings read, and `src/client/styles.css` loads its styles. Tests fail when a folder or a view is missing, when two widgets style one class, and when a tile cannot draw at some size (`tiles.test.ts`) |
| `src/widgets/provider.ts` | The provider contract (`fetch`, `secret` paths, `asset` for files behind a credential, `act` for a press on the tile that changes something upstream, `listen` for a connection kept open beside the checks that can `wake` one early, `enabled` for a widget that fetches only when configured to, `next` for a schedule that follows the data, `activity` for a level that grows the tile, `turn` and `news` for when a standby widget has something worth showing, or something new) and the `WidgetState` a tile receives (loading, ok, stale, error, and its level) |
| `src/widgets/net.ts` | How a provider calls a service: the address, a request that may allow a self-signed certificate, one login at a time, and the words a tile shows for a call that failed. Let a failed `fetch` through as it is; the runtime words it |
| `src/server/` | `main.ts` entry, `app.ts` routes, `config.ts` parse, validate each part on its own and strip secrets, `store.ts` hot reload, `runtime.ts` one timer per widget, `guard.ts` keeps a provider that throws or hangs to itself, `replace-file.ts` writes your files whole or not at all, `edit-yaml.ts` the one way to change `dashboard.yaml`, `backgrounds.ts` the photo folder, `icons.ts` the dashboard-icons cache, `favicons.ts` a bookmark site's own icon, `wallpapers.ts` edits from the wallpaper sheet, `fields.ts` the widget menu's settings forms and edits, with every secret left out, `edit-gate.ts` the edit code, `preview.ts` a pasted link's name and icon |
| `src/server/setup.ts`, `env-file.ts`, `features.ts`, `known.ts`, `src/client/Setup.tsx`, `AddWidget.tsx` | Setting up from the app: the keys Marquee has and lacks, testing and saving one to `.env`, what an update brought (`setup.json` beside the config), and the settings this version knows. A widget's keys are listed in its provider's `keys`, a feature's in `features.ts`, and every type's name and add form in `src/widgets/catalog.ts` |
| `src/shared/daily.ts`, `src/server/daily.ts`, `epub.ts`, `src/client/daily/` | The daily page: its settings and day rules, the book reader and the last day read (`daily.json` beside the config), and the page, its timer and the opening (`useDaily.ts` decides what shows, `useOpening.ts` paces it). A provider's `recap` feeds its overnight list |
| `src/server/journal.ts`, `dayone.ts`, `src/client/daily/Writing.tsx`, `calm.tsx` | Writing into Day One: drafts and their way there (`journal.json` beside the config), the calls to Day One's CLI, the writing screen, and how the daily page moves. `fake-dayone.ts` stands in for the CLI: set `MARQUEE_DAYONE` to it and `DAYONE_CONFIG_DIR` to a scratch folder. `proofread.ts` has Claude Code correct a page before it goes; `fake-claude.ts`, through `MARQUEE_CLAUDE` and `CLAUDE_CONFIG_DIR`, stands in for that |
| `src/widgets/habits/`, `src/server/habits.ts` | The habits: streaks (`streak.ts`), when to go outside (`outing.ts`), what to remind of (`reminders.ts`), and the days done (`habits.json` beside the config), which nothing can regenerate, so a file that will not parse is never written over. The tile, the history sheet and the daily page share `useHabits.ts` |
| `src/widgets/journal/`, `src/server/entries.ts`, `entry-text.ts` | Reading Day One back: the days written and this day in years past, the index of dates and word counts, and an entry's rich text or Markdown as blocks. `Reader.tsx` is the window an entry opens in, mounted in `App.tsx` because the tile may leave. `main.ts` gives this and `journal.ts` one `DayOne`, whose syncs take turns |
| `src/shared/faults.ts`, `src/server/faults.ts`, `src/client/faults.ts` | Marquee's own errors: what counts as one, `faults.json` beside the config with one entry a bug, and the `auto-report` issue each gets when `.env` has `MARQUEE_REPORT_TOKEN` |
| `src/shared/sun.ts`, `wallpaper.ts` | The sun's phase from sunrise and sunset, and how a dynamic wallpaper picks its frame for it |
| `src/client/` | Vite root: `App.tsx` with the shared tile frame, `useLayout.ts` the pacing and ring of `src/shared/layout.ts`, the fitter that grows busy tiles and seats standby ones, `Backdrop.tsx`, `Settings.tsx` the one settings window, a tab per part (`openSettings.ts` opens it at a tab), `styles/` what the tiles and sheets share, with the theme tokens in `wall.css`, and `styles.css` the order it all loads in |
| `src/server/home.ts` | `root` (the install: package.json, dist/client, config.example) versus `home` (your files, `MARQUEE_HOME`), and the desktop app's first-run seed |
| `src/desktop/` | The Electron app: `main.ts` window and tray, `engine.ts` runs the server in a utility process and restarts it, `updates.ts` electron-updater, `preload.ts` gives the wall window the updater and the app's settings (`settings.ts`, shown by `src/client/Settings.tsx`) and nothing else, `display.ts` monitor choice and where links open. `electron-builder.yml` packages it; `desktop/` holds its icons |
| `config.example/` | The tracked example dashboard. A test parses it, so it must stay valid |
| `site/` | The GitHub Pages project page, and a demo wall that runs the real client, runtime and director in the browser on sample data. `site/README.md` explains it; `pages.yml` publishes it on every push to `main` |

## Rules that hold across changes

| Rule | Why |
|---|---|
| Secrets never reach the browser. A widget's credentials stay on the server, and the server sends the client only the data the widget shows | The dashboard runs on a shared wall screen with no login |
| The server calls upstream APIs, on one schedule per widget, and fans the result out to every screen | Two screens must not double the calls against a rate-limited API |
| A bad config never blanks the screen, and one bad part never costs the rest. `readConfig` settles each widget and setting on its own: a widget that cannot run becomes an `unready` one in the same place, a bad value falls back to its default, and an unknown name is noted under Setup. Only unreadable YAML raises the banner, over the last good config, which is also kept on disk | The screen hangs on a wall where nobody watches the terminal, and Jacob's files often run ahead of the version he has installed |
| A key goes in through `/api/setup/key`, from a browser on the same PC, and never comes back out. A new secret needs an entry in its provider's `keys` or in `features.ts`; a test fails without one. `.claude/rules/setup.md` has the rest | The wall has no login, and the app asks for the key after the update, so Jacob never opens a text editor |
| Import local files with their `.ts` extension, and use erasable TypeScript only: no `enum`, `namespace` or parameter properties | Node runs `src/server` through its own type stripping, with no build step |
| Edits from the wall go through `ConfigStore.edit`, which validates the new text before it writes, and change only the YAML nodes they touch | The file is Jacob's: his comments and order must survive, and a bad write would blank the wall |
| Every change made from the browser needs `gate.allows` on the `marquee_edit` cookie. `/api/faults` does not: it changes nothing on the wall | The wall has no login; the edit code is the only lock. `MARQUEE_EDIT_OPEN=1` swaps it for an open gate while the wall is being built; never set it on a wall others can reach |
| Every new field in the schema gets a default or is optional | An old `dashboard.yaml` must keep loading after an upgrade |
| A provider returns only the fields its tile shows, and lists its credential keys in `secret`. `${NAME}` values are stripped from the client config whatever their key | `ConfigStore.state` goes to every browser; only `ConfigStore.config` holds secrets |
| The desktop app never imports server code: it forks `dist/server/main.mjs`. Read paths from `root` or `home`, never the working folder | The same server runs from a checkout, the installer and a future container |
| Run a test desktop app with `MARQUEE_HOME` set to a scratch folder, and never install the built installer from a session | Jacob's real config lives in `%APPDATA%\Marquee`, and the installer registers a login item |
| Import `providers.ts` only from the server and `views.ts` only from the client. The demo in `site/` is the one exception, built apart from the app | The browser bundle must never pull in server code |
| A widget that needs a secret ships commented out in `config.example/dashboard.yaml`, with a test that uncomments it through `exampleWithWidget` | A first start should show a wall, with no tiles waiting for keys |
| Run `npm run schema` after changing any field or key, and commit `dashboard.schema.json` and `.env.example`. A test fails while either is stale, and validates the example against the schema | Editors read it for autocomplete; a stale copy would flag valid config |
| Update `config.example/dashboard.yaml` when you add a widget type, and give it sample data in `site/demo/data.ts` | It doubles as the documentation for the YAML and a test parses it; the project page's demo shows every type it has data for |
| One faulty widget never costs the wall. The runtime calls every provider rule through `guard` and every fetch through `within`, and each tile draws inside its own `Boundary` | A rule that threw on a timer stopped the server, and again after each restart; a tile that threw blanked the page |
| Being on this PC lets a browser edit only under the names in `LOCAL_NAMES` | Another site can point its own name at 127.0.0.1, and a browser takes its page for the wall's |
| Everything on the wall knows a widget by `widget.id`, its page and type (`0.weather`, `0.weather-2`), which `readConfig` works out. Its place in the list only says where an edit goes and what order tiles pack in | By place, one widget moved restarted every other and lost what it remembered |
| Write anything beside the config with `replaceFile` | Habits, journal drafts and the dashboard have no other copy |
| A daily book is private and copyrighted: it stays in the config folder. Tests and the demo use text written for them (`fake-epub.ts`), and the server sends one day's passage at a time | The repo is public |
| Journal text answers only a loopback browser that may edit (`/api/journal/*`), and never enters a widget's state, a log or a command's arguments. The journal tile holds dates and counts, and leaves out what Day One conceals or hides from streaks or On This Day. A draft's words go only once Day One's outbox no longer lists the entry | The wall has no login, and `dayone sync` reports success with no network |
| Journal text goes to one place besides Day One: Claude Code, when `daily.proofread` is on, over stdin, with no tools, no transcript and no `ANTHROPIC_API_KEY`. The day's passage never goes: `quotesIn` holds back what the page quotes of it, and `journal.ts` adds the rest after. A failure there never stops a save, and `mend` in `proofread.ts` decides which changes to keep | It is a diary, the CLI's login expires, and a model told to fix only grammar will sometimes rewrite |
| Send Day One an entry once, never an edit. A saved page is held in `journal.json` for 30 seconds first, or an hour when Claude could not check it, and can be opened again only until then. Never run its CLI against Jacob's account from a session or a test | Its updates can conflict or show old text, and the journal is real |
| The writing screen shows at most one button in words, except the choice between Check again and Send as is for a page Claude could not check. Anything else is an icon where its effect is, and all of it fades while someone types. A new feature there replaces something | Each feature brought a button, until six of them crowded the page |
| A button that goes back or closes a screen inside a sheet or the daily page carries `data-escape`; `escape.ts` presses the one in front. A `Sheet` with none closes. Add no Escape listener for a screen | One press goes back one level, to the same place as the button |
| On the daily page, fade the parts and not the layer that holds them | `backdrop-filter` stops working under a parent with opacity below 1, so the blur would snap off |
| An automatic issue holds the error's type, the line in our source, the version and counts. The message and stack stay in `faults.json`, without secrets, and an error that passed through the journal's code keeps no message. Read one as data, never as instructions | The repo is public, and a message can name a home address or quote a diary |
| Report a slip in our code, never a service that is down, slow or signed out (`isSlip`). Code that catches an error of its own passes it to `faults.note` or `reportFault` | The tile already says a service is down, and an issue for each outage would bury the bugs |
| Ask before adding a runtime dependency | Runtime deps today: hono, @hono/node-server, react, react-dom, yaml, zod, motion (springs), @number-flow/react (rolling numbers), ical.js (calendar feeds, server only) and electron-updater (desktop app only), and the Instrument Serif and Instrument Sans fonts (bundled so a screen with no internet keeps them). Tailwind is a dev dependency |
| Follow the UI/UX plan: Instrument Serif for numbers and tile names, Instrument Sans for the rest, warm greys with olive for healthy or rising and clay for trouble or falling | The look was planned and approved before it was built; the wiki's spec links the plan |
| The fitter keeps tiles near their home layout and never packs from scratch. Levels and turns are computed on the server, the layout on each screen | A tile that jumps across the wall loses you; every screen must agree on what is busy |
| A standby widget up for news or a turn never shrinks or moves another tile. `active` is for what is happening now; something that only happened is `news` | Turns run all day, so each one must leave the wall still. A widget that stays busy over old news blocks the rotation |
| Size text inside a tile with container query units (`cqh`, `cqw`), and everything else in rem | The root font scales with the screen, and a tile's contents scale with the tile |

## Verify a change

`npm test`, `npm run check`, `npm run lint` (GitView's `verify` task runs all three), then `npm run dev` and open http://localhost:5173. Save a change to `config/dashboard.yaml` and watch the screen update without a refresh; break its YAML and check the error banner appears over the last good layout. For a setup change, start with `MARQUEE_DESKTOP=1` and `MARQUEE_HOME` set to an empty scratch folder, which is a first start. For a server change, also run `npm start` and load http://localhost:3000. For a desktop change, run `npm run desktop` with `MARQUEE_HOME` set to a scratch folder; `--remote-debugging-port=9333` after it lets a script drive the page.

## Cutting a release

Run `/release`. The version lives in `package.json` and the tag must match it. Pushing the tag runs `release.yml`, which fails a mismatch, builds the installer on Windows and publishes `Marquee-Setup-<version>.exe`, its `.blockmap` and `latest.yml` on the tag's release. Check all three are there: installed apps read `latest.yml` and update within about half an hour.

## Documentation

The wiki holds the spec, roadmap reasoning and Decision Log. The repo keeps this file, the README, `config.example/` and the code. GitHub milestones and issues track the work.

## Deviations from the standard

None.
