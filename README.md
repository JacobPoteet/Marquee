<div align="center">

# Marquee

**A self-hosted wall dashboard for your spare monitor, set up in one YAML file.**

[Live demo](https://jacobpoteet.github.io/Marquee/) · [Download for Windows](https://github.com/JacobPoteet/Marquee/releases/latest) · [All settings](config.example/dashboard.yaml) · [Roadmap](https://github.com/JacobPoteet/Marquee/milestones)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/wall-dark.jpg">
  <img alt="A Marquee wall with tiles for the clock and weather, stocks, Plex, news, smart home, homelab status and more" src=".github/wall-light.jpg">
</picture>

</div>

Save the file and every open screen updates in place. When something happens, such as a service going down or a movie starting, that tile grows and the quiet ones make room.

## What goes on the wall

| | Widgets |
|---|---|
| **Your day** | Clock, weather, calendar (any ICS feed), habits with streaks, your Day One journal, bookmarks, search |
| **Homelab** | Service up/down, Proxmox, Pi-hole, qBittorrent |
| **Media** | Plex streams (through Tautulli), Sonarr, Radarr and Prowlarr |
| **House** | Homebridge locks, doors, sensors and lights; UniFi Protect cameras and doorbell |
| **Following** | News from RSS or Atom, stocks, sports scores, GitHub, [LunchSpecial](https://lunchspecial.app) |

Add more than fit: a widget set to `show: standby` waits off the wall and takes its turn, or jumps in when it has news.

There is also an optional **daily page**, shown the first time you open the wall each day: a passage from a book of daily readings, your calendar, the weather, what happened overnight, and a writing timer. [More below](#the-daily-page).

## Install on Windows

1. Download `Marquee-Setup-<version>.exe` from the [latest release](https://github.com/JacobPoteet/Marquee/releases/latest) and run it. No admin prompt.
2. The installer isn't code-signed, so Windows warns you once. Choose **More info**, then **Run anyway**.
3. The wall opens full screen on your spare monitor. Click the gear in the bottom-left corner to add widgets, paste API keys and pick the monitor.

Marquee lives in the tray and updates itself. Your dashboard, keys and history are in `%APPDATA%\Marquee`, which updates and uninstalls leave alone. Back up that folder, or copy it to move to another PC. Server logs are in `app\logs\engine.log` inside it.

## Run it as a server

With Node 22.18 or newer:

```bash
git clone https://github.com/JacobPoteet/Marquee.git
cd Marquee
npm install
cp -r config.example config   # your dashboard
cp .env.example .env          # your keys and passwords
npm start                     # http://localhost:3000
```

On Windows, `tools/init-config.ps1` does both copies. For a single file that runs without `node_modules`, use `npm run bundle` and run `dist/server/main.mjs`. A Docker image is planned.

## Configure

Tiles sit on a 6×4 grid in four sizes: `small` (1×1), `wide` (2×1), `tall` (1×2) and `large` (2×2).

```yaml
# yaml-language-server: $schema=../dashboard.schema.json
title: Office wall
pages:
  - name: Home
    widgets:
      - type: clock
        size: large
      - type: homelab
        size: wide
        services:
          - { name: Plex, url: "http://plex.lan:32400", icon: plex }
      - type: tautulli
        url: "http://tautulli.lan:8181"
        key: "${TAUTULLI_KEY}"    # the value lives in .env
```

[`config.example/dashboard.yaml`](config.example/dashboard.yaml) documents each widget and where to get its key. The first line above gives you autocomplete in editors with YAML support.

A mistake in the file won't blank the wall. A broken widget costs its own tile, and broken YAML leaves the last good layout up under a banner.

**Editing from the wall.** The Windows app lets you do this on its own PC. Elsewhere, set `MARQUEE_EDIT_CODE` (8 characters or more) in `.env`. You can then manage widgets, bookmarks, teams, tickers and wallpaper from the gear. Without a code the wall is read-only. You can paste API keys only on the PC that runs Marquee; they go to `.env` and never come back to a browser.

<details>
<summary><b>Server settings</b> (set in <code>.env</code>)</summary>
<br>

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind. The Windows app listens on its own PC alone; set `0.0.0.0` to reach it from other screens |
| `MARQUEE_CONFIG` | `config/dashboard.yaml` | Path to the dashboard file |
| `MARQUEE_HOME` | the folder you start in | Where `config/` and `.env` live |
| `MARQUEE_EDIT_CODE` | unset | The code that unlocks editing from the wall |
| `MARQUEE_REPORT_TOKEN` | unset | For the maintainer: files an issue here when Marquee's own code fails |
| `MARQUEE_EDIT_LOCAL` | `1` in the Windows app, else `0` | `1` lets the same machine edit with no code. Keep it off behind a reverse proxy, where each request looks local |
| `MARQUEE_EDIT_OPEN` | unset | `1` lets **any** browser edit with no code. For setup on a trusted machine only |

</details>

## The daily page

Turn it on under **Daily page** in the settings and choose a book: an EPUB without copy protection that has an entry under each date. Write on paper while the timer runs, or type into [Day One](https://dayoneapp.com). If the time runs out while you type, Marquee waits for a pause to say so. Press **Keep going** and the clock counts up for as long as you like.

<details>
<summary><b>Connect Day One</b></summary>
<br>

On the PC that runs Marquee, install Day One's [command line tool](https://github.com/Automattic/DayOne-Cli):

```bash
npm install -g @dayone/cli
dayone setup
dayone sync
```

It signs in with an email and password, so set a password first if you use Apple or Google. Then pick a journal under **Daily page → Write in**.

- Your words are saved on this PC as you type, and removed once Day One has them.
- **Passage Response**, the quote mark beside the title, quotes the day's passage under your words with its book, author and date. It also tags the entry with the book's name, such as `#dailydad`, so you can filter for your responses.
- Each save makes a new entry. Edit old ones in Day One.
- Misspelled words are underlined as you type, checked on this PC. In the Windows app, right-click one for suggestions or to add it to the dictionary.
- Spelling and grammar correction is optional and off by default. It sends your page to Claude through [Claude Code](https://claude.com/claude-code), on your Claude subscription. The day's passage is never sent or changed, even where you quote it.
- If Claude cannot check a page, Marquee holds it for up to an hour so you can sign in and check again, or send it as it is.

</details>

## Develop

```bash
npm run dev       # server and Vite, reloading on save: http://localhost:5173
npm test          # also: npm run check, npm run lint
npm run schema    # after changing a widget's fields
npm run desktop   # run the Windows app from this checkout
npm run dist      # build the installer
```

Set `MARQUEE_HOME` to a scratch folder before `npm run desktop`, so a test run leaves your real dashboard alone.

## License

[MIT](LICENSE)
