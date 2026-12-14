# Marquee

A self-hosted wall dashboard configured in one YAML file. A Node server (Hono) loads the config, fetches widget data and pushes both to every open screen over server-sent events; a React client renders them. It runs on Jacob's homelab and on any monitor that can open a browser.

Follows the workflow standard in the user CLAUDE.md: squash merges, `/ship` to land a PR, `/release` to cut one, bugs fixed when found. Deviations are listed at the end.

## Commands

```bash
npm run dev     # node --watch server on :3000 + Vite on :5173 (proxies /api)
npm start       # vite build, then the server serves dist/client on :3000
npm run serve   # the server alone, over an existing dist/client
npm test        # vitest, src/**/*.test.ts
npm run check   # tsc --noEmit
npm run lint    # oxlint
```

`tools/init-config.ps1` copies `config.example/` to `config/` and `.env.example` to `.env`. Browser preview: `.claude/launch.json`, server `marquee`. GitView tasks: `gitview.toml`.

## Layout

| Path | Holds |
|---|---|
| `src/shared/schema.ts` | The zod schema for `dashboard.yaml` and the types both sides use |
| `src/server/` | `main.ts` entry, `app.ts` routes, `config.ts` parse and validate, `store.ts` hot reload |
| `src/client/` | Vite root: `App.tsx`, one component per widget in `widgets/`. `@/` resolves here |
| `src/client/components/ui/` | shadcn/ui components, copied in by `npx shadcn@latest add <name>`. Ours to edit |
| `config.example/` | The tracked example dashboard. A test parses it, so it must stay valid |

## Rules that hold across changes

| Rule | Why |
|---|---|
| Secrets never reach the browser. A widget's credentials stay on the server, and the server sends the client only the data the widget shows | The dashboard runs on a shared wall screen with no login |
| The server calls upstream APIs, on one schedule per widget, and fans the result out to every screen | Two screens must not double the calls against a rate-limited API |
| A bad config never blanks the screen. `ConfigStore` keeps the last good config and reports errors beside it | The screen hangs on a wall where nobody watches the terminal |
| Import local files with their `.ts` extension, and use erasable TypeScript only: no `enum`, `namespace` or parameter properties | Node runs `src/server` through its own type stripping, with no build step |
| Every new field in the schema gets a default or is optional | An old `dashboard.yaml` must keep loading after an upgrade |
| Update `config.example/dashboard.yaml` when you add a widget type | It doubles as the documentation for the YAML and a test parses it |
| Build UI from shadcn/ui, Tailwind, Motion and NumberFlow before writing a component by hand | Jacob chose the libraries over hand-built visuals (#3). A changing number goes through NumberFlow |
| After `shadcn add`, check the new files import `cn` from `@/lib/utils`, and that `package.json` gained no package named `cn` | The CLI misreads this repo's alias, rewrites the import to `"cn"` and installs an unrelated npm package by that name |
| Ask before adding a runtime dependency | Server: hono, @hono/node-server, yaml, zod. Client: react, react-dom, motion, @number-flow/react, radix-ui, lucide-react, class-variance-authority, clsx, tailwind-merge. Tailwind and the Geist fonts are dev deps that Vite bundles |

## Verify a change

`npm test`, `npm run check`, `npm run lint` (GitView's `verify` task runs all three), then `npm run dev` and open http://localhost:5173. Save a change to `config/dashboard.yaml` and watch the screen update without a refresh; break it (a `span: 20`) and check the error banner appears over the last good layout. For a server change, also run `npm start` and load http://localhost:3000.

## Cutting a release

Run `/release`. The version lives in `package.json` and the tag must match it. No release workflow exists yet; it arrives with the Proxmox install script in v1.0.

## Documentation

The wiki holds the spec, roadmap reasoning and Decision Log. The repo keeps this file, the README, `config.example/` and the code. GitHub milestones and issues track the work.

## Deviations from the standard

None.
