# Marquee

A self-hosted wall dashboard for a spare monitor. You describe the screen in one YAML file: clocks, bookmarks, and, on the roadmap, live widgets for your homelab services, stock quotes, a news crawl and camera feeds. Marquee reloads the file when you save it, and every open screen updates in place.

Marquee is early. The [milestones](https://github.com/JacobPoteet/Marquee/milestones) list what comes next.

## Run it

You need Node 22.18 or newer. Marquee runs its TypeScript on Node's built-in type stripping, so the server needs no build step.

```bash
git clone https://github.com/JacobPoteet/Marquee.git
cd Marquee
npm install
cp -r config.example config   # your dashboard, gitignored
cp .env.example .env          # your secrets, gitignored
npm start                     # builds the client, then serves http://localhost:3000
```

On Windows, `tools/init-config.ps1` does both copies.

Leave the terminal open while the dashboard runs. A Proxmox LXC install script and a Docker image arrive with v1.0.

## Configure it

Edit `config/dashboard.yaml`. Each page holds widgets on a 12-column grid:

```yaml
title: Office wall
pages:
  - name: Home
    widgets:
      - type: clock
        span: 4
      - type: bookmarks
        span: 8
        groups:
          - name: Developer
            links:
              - { name: GitHub, abbr: GH, url: "https://github.com" }
```

Write secrets as `${NAME}` and put the value in `.env`. Marquee refuses a file that names a variable `.env` lacks, and shows the error on screen while it keeps the last good layout up.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `HOST` | `0.0.0.0` | Address the server binds |
| `MARQUEE_CONFIG` | `config/dashboard.yaml` | Path to the dashboard file. Falls back to the example when yours is missing |

## Develop

```bash
npm run dev     # server on :3000 and Vite on :5173, both reloading on save
npm test        # vitest
npm run check   # tsc
npm run lint    # oxlint
```

## License

MIT
