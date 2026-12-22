# Project page

The GitHub Pages site: `index.html` is the page and `demo/` is the wall behind it. `vite.site.config.ts` builds both to `dist/site`, and `.github/workflows/pages.yml` publishes them on every push to `main`.

```bash
npm run site          # dev server on http://localhost:5174
npm run site:build    # dist/site, as Pages serves it
```

## The page is the wall

The demo fills the screen in a pinned frame, and the page scrolls over it. Each `<section data-time>` in `index.html` is a moment in the wall's day:

| Attribute | Sets |
|---|---|
| `data-time` | The wall's clock, as `20:30` |
| `data-dark` | The dark theme |
| `data-events` | The events switched on, by name from `demo/data.ts`. Every other one goes off. The first one's tile steps forward and the rest of the wall fades back |

To add a moment, add a section with a headline of two to four words.

A click anywhere on the wall pokes the tile under it, and a label beside the pointer says what a click will do. `demo/poke.ts` holds both. On a screen narrower than the wall, `page.ts` pans to the tile that changed, and a swipe pans by hand.

## The demo wall

The demo runs the app's own code. `demo/main.tsx` mounts `src/client/App.tsx`, and `demo/server.ts` runs the real `parseConfig`, `WidgetRuntime` and `Director` in the browser. Each provider keeps its own rules for when a tile grows, stands by or gives up its place. The demo replaces `fetch`, which answers with the sample data in `demo/data.ts`, and skips the waits, so a tile answers a click at once.

| File | Holds |
|---|---|
| `demo/dashboard.yaml` | The demo's config |
| `demo/data.ts` | Sample data for each widget type, and the events that change it. Typed against each widget's schema, so `npm run check` fails when a data shape changes |
| `demo/server.ts` | The in-browser server: runs the runtime and flips the events |
| `demo/time.ts` | The wall's clock. It swaps the frame's `Date`, so it has to stay the first import in `main.tsx`. The runtime and director run on real time, which never jumps |
| `demo/bridge.ts` | What the page can ask of the wall, and the loop that plays under the headline and at `/demo/` |
| `demo/sky.ts` | The landscape, a WebGL 2 shader that follows the wall's clock. Keep its noise in the textures: worked out in the shader, it took Windows drivers 30 seconds to compile. Without WebGL 2 the app's painted valley shows |
| `demo/poke.ts` | What a click on each tile does |
| `demo/demo.css` | Room for the headline, the tile that steps forward, the lift under the pointer and the entrance |
| `demo/useConfigState.ts`, `demo/useEdit.ts` | Stand-ins for the client hooks of the same names. The Vite config swaps them in for `App.tsx` only |
| `demo/stubs/node.ts` | What `node:` imports resolve to in the browser. Only the real fetches use them |

Every name, price and headline in `data.ts` is made up, apart from the Blender open movies Plex plays. Keep it that way: no real hostnames, places or people.
