# Project page

The GitHub Pages site: `index.html` is the page and `demo/` is the wall it embeds. `vite.site.config.ts` builds both to `dist/site`, and `.github/workflows/pages.yml` publishes them on every push to `main`.

```bash
npm run site          # dev server on http://localhost:5174
npm run site:build    # dist/site, as Pages serves it
```

## The demo wall

The demo is the real Marquee, not a recording. `demo/main.tsx` mounts `src/client/App.tsx`, and `demo/server.ts` runs the real `parseConfig`, `WidgetRuntime` and `Director` in the browser. Each provider keeps its own `activity` and `spotlight` rules; the demo replaces only `fetch`, which answers with the sample data in `demo/data.ts`.

| File | Holds |
|---|---|
| `demo/dashboard.yaml` | The demo's config. The page's editor starts from it |
| `demo/data.ts` | Sample data for each widget type, and the events the page can switch on. Typed against each widget's schema, so `npm run check` fails when a data shape changes |
| `demo/server.ts` | The in-browser server: parses the YAML, runs the runtime, writes the director's log |
| `demo/bridge.ts` | Messages between the page and the demo frame, and the autoplay script |
| `demo/useConfigState.ts`, `demo/useEdit.ts` | Stand-ins for the client hooks of the same names. The Vite config swaps them in for `App.tsx` only |
| `demo/stubs/node.ts` | What `node:` imports resolve to in the browser. Only the real fetches use them |

The demo runs ten times faster than a real wall: `director.gap` and `hold` in its YAML are a tenth of the defaults, and `server.ts` divides each provider's `rise` and `settle` by ten. A homelab service counts as down after a minute, a rule inside its `level` function, so `data.ts` starts the NAS's outage 54 seconds back.

Every name, price and headline in `data.ts` is made up, apart from the Blender open movies Plex plays. Keep it that way: no real hostnames, places or people.

## The fitter comparison

`page.ts` runs `fit` and `pack` from `src/shared/layout.ts` on the demo's tiles. The left grid packs the sizes `fit` chose in listed order; the right grid is `fit` itself.
