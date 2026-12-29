# Marquee

A self-hosted wall dashboard for a spare monitor. You describe the screen in one YAML file: clocks, the weather, bookmarks, a search box, up or down status for your homelab services, Sonarr, Radarr and Prowlarr counts, qBittorrent downloads, what is playing on Plex, Pi-hole's blocking, Proxmox load, your Homebridge locks, doors and sensors, UniFi Protect camera snapshots and doorbell rings, stock quotes, your GitHub streak and pull requests, who is playing [LunchSpecial](https://lunchspecial.app), headlines from any news feeds, and the habits you keep, with a nudge to get out for a walk while the weather holds. Marquee reloads the file when you save it, and every open screen updates in place.

The [project page](https://jacobpoteet.github.io/Marquee/) runs a live demo wall in your browser.

Marquee is early. The [milestones](https://github.com/JacobPoteet/Marquee/milestones) list what comes next.

## Run it on Windows

Download `Marquee-Setup-<version>.exe` from the [latest release](https://github.com/JacobPoteet/Marquee/releases/latest) and run it. It installs for your user only, with no admin prompt, and opens the wall full screen on your spare monitor. Windows warns once that the publisher is unknown, because the installer is not code-signed: choose **More info**, then **Run anyway**.

Marquee then lives in the tray. Its settings open from the gear in the wall's bottom-left corner, or from **Settings** in the tray icon's menu. They sit in one window with a tab for each part: **Widgets**, **Wallpaper**, **Daily page**, **Setup**, **Screen**, **Power** and **About**. Under **Screen** and **Power** you pick the monitor (**Identify** flashes each one's number, for two monitors of the same model), leave full screen (or press F11), change the text size, hide the pointer when it stops moving, dim the wall at night, keep the screen on all day or during set hours, and stop Marquee starting with Windows. **Daily page** sets up the [daily page](#the-daily-page), and **Setup** takes your [keys](#keys-and-setup) and opens your files. It updates itself from GitHub: it checks every half hour, downloads in the background, and installs once you leave the PC idle for two minutes or lock it. Windows tells you the new version once it is running.

Your files live in `%APPDATA%\Marquee`, and updates and uninstalls leave them alone:

| File | Holds |
|---|---|
| `config\dashboard.yaml` | Your dashboard. The first run copies the example here |
| `config\books`, `config\daily.json` | The book for the daily page, and the last day you read it |
| `config\habits.json` | The days you did each habit |
| `config\journal.json` | What you typed on the daily page, until Day One has it |
| `config\setup.json` | What the setup sheet has shown you, and what you answered with **Not now** |
| `config\dashboard.last.yaml` | The last `dashboard.yaml` Marquee could read, for a start while yours is broken |
| `.env` | Your keys and passwords. The app writes it for you under **Setup** |
| `app\logs\engine.log` | What the server printed since the app started |

To move an existing setup across, quit Marquee from the tray, copy your `config` folder and `.env` into `%APPDATA%\Marquee`, and start it again.

The app listens on this PC only, so the wall edits with no code. It answers only to `localhost` and `127.0.0.1`. Set `HOST=0.0.0.0` in `.env` to open the wall from other screens on your network; they need `MARQUEE_EDIT_CODE` to edit. Links on tiles open in your default browser.

## Run it as a server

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

Leave the terminal open while the dashboard runs. `npm run bundle` also writes the whole server into `dist/server/main.mjs`, which runs with `node` and no `node_modules`. A Docker image is planned.

## Configure it

Edit `config/dashboard.yaml`. Widgets sit in frosted tiles on a 6 by 4 grid that fills the screen, in front of a nature photo. Each tile is `small` (1×1), `wide` (2×1), `tall` (1×2) or `large` (2×2):

```yaml
title: Office wall
tiles: ivory          # or slate, for dark photos
background:
  folder: photos      # beside dashboard.yaml; one photo an hour, fading between them
pages:
  - name: Home
    widgets:
      - type: clock
        size: large
      - type: bookmarks
        size: wide
        groups:
          - name: Developer
            links:
              - { name: GitHub, abbr: GH, url: "https://github.com" }
```

With two or more photos in the folder, **Next photo** under **Wallpaper** in the settings skips to the next one on that screen. With no `background` set, the wall shows a painted mountain valley. `config.example/dashboard.yaml` lists every option.

### Tiles that grow when something happens

`size` is a tile's quiet size. When something happens, the tile grows and the quiet tiles around it shrink to make room:

| Tile | Grows when | Shrinks back |
|---|---|---|
| `homelab` | A service has been down for a minute | 2 minutes after everything is back up |
| `proxmox` | CPU or memory has been above 90% for 5 minutes | 2 minutes after it drops below |
| `tautulli` | Anyone is streaming | 2 minutes after the last stream stops |
| `qbittorrent` | Anything is downloading | 30 seconds after the queue empties |
| `arr` | Sonarr or Radarr imported something, which it lists as Just added | 30 minutes after the import |
| `news` | A top story holds the top slot, or two feeds carry the same story within 15 minutes, shown as Breaking | When the story leaves |
| `homebridge` | A door, window or lock changes. It alerts when one stays open or unlocked for `alert` minutes (10 by default), or a sensor finds a leak, smoke or carbon monoxide | A minute after everything is closed and locked again |
| `github` | A pull request is open, or a default branch fails its checks, and it changed in the last day. A failure is an alert | A minute after it is merged, closed or fixed |
| `lunchspecial` | Today has drawn far more games than chance puts in a usual day | At midnight Eastern, when the game rolls over |
| `calendar` | A timed event is `soon` minutes (15) away, until ten minutes after it starts | Once it has started ten minutes ago |
| `sports` | A tracked team's game is `before` minutes (15) from starting, on, or final for under `after` minutes (30) | When the game leaves that window |
| `protect` | A camera sees a person, vehicle, animal or package (`motion: smart`), or any motion (`motion: all`). The doorbell ringing is an alert | A minute and a half after the detection ends, or two and a half minutes after a ring |

A small tile grows to its type's busy form (Plex to `wide` for one stream and `large` for more, downloads to `wide` for one download and `large` for more); a wide or tall one grows to `large`. Set `busy:` to a size of your own, or `busy: none` to keep a tile still. Tiles stay near their place: the growing tile stays put, its neighbours move as little as they can, and the quiet tiles listed last give up room first. Set `shrink: false` on a tile that must keep its size. When there isn't room for every busy tile, an alert (a down service, a hot server) wins over a stream or a download. One tile changes at a time: the server's director grants each grow or shrink in turn, 20 seconds apart (`director: { gap: 20 }`), longest wait first, and an alert skips the line. After 10 minutes with nothing moving (`idle`), the director shows off a widget that has something worth showing, in turn, for 2 minutes (`hold`): the library's coming episodes and releases, the clock's forecast, a waiting story about your stocks or the market's movers, the weather's days when rain or snow is due, or more headlines. A tile that is busy and holding still, such as a long stream, does not stop it. Something real happening ends the spotlight. `director: { spotlight: false }` keeps a still wall still. Every screen gets the same changes at the same moment. A tile that grew pulses a clay ring four times, then keeps the ring until you move the mouse or 10 minutes pass. On a phone the tiles keep their order, and a busy tile switches to its busy view where it is.

### Standby widgets take turns

`show: standby` keeps a widget off the wall until its turn, so you can add more widgets than the wall has room for. A standby widget comes up for one of three reasons, in this order:

| Reason | For example | What it does |
|---|---|---|
| Something is happening | A stream, a live game, an event about to start, a failed build | Comes up at its busy size and stays until it ends |
| Something is new | An event just added for the next 12 hours, a pull request that opened or turned ready, a release, an import, a crowd on Lunch Special | Goes to the front of the line for one whole turn |
| Its turn came round | Pi-hole's share blocked, your GitHub streak, the days ahead on a calendar | Whoever has been off the wall longest goes next |

Tiles come and go one at a time, with an uneven wait of a few minutes after each move: one leaves, a while later another arrives, and the number up keeps changing. `director: { clutter: balanced }` sets how many: `minimal` is one at a time with gaps between, `light` one or two, `balanced` one to three, and `full` as many as fit. All but `full` leave some of the wall empty most of the time. The one that leaves is the oldest still up, after at least `stay` minutes (15). Something new skips the wait, and may be one more than that number for a while. Tiles up for news or a turn sit in cells no other tile uses, or in the place of an idle tile at that tile's size: Plex with nobody watching, downloads with nothing downloading, markets that are all shut. They never shrink a tile. With neither, they wait. A borrowed place goes back to its tile after the turn, for at least as long again. A widget with nothing to show, such as Plex with no streams, is passed over.

A widget where something is happening may do more: it takes an idle tile's place, or with none to take, quiet tiles shrink to make room. `replaces: [tautulli, Markets]` names the tiles a standby widget may take, in order, by widget type or title; without it, the last-listed idle tile goes first. `rotate: false` skips the turns, so the widget comes up only when something happens or is new, and `director: { spotlight: false }` does that for all of them. Marquee learns what is there on its first check, so nothing counts as new after a restart. `show: off` keeps a widget in the file with no tile and no calls.

A page whose tiles ask for more than the grid's 24 cells shrinks its quiet tiles, the last listed first, until they fit. If they don't fit even at `small`, a notice on the wall says so and the extra tiles spill off the bottom.

### The daily page

The first time you open Marquee each day, it can greet you with one page before the wall: a passage to read, the time and date, your calendar, the weather and sunset, and what happened overnight (library additions, doorbell rings, services that went down). Press **Write** and a sun crosses the screen while you write in your journal, on paper or right there; a soft bell ends it. The settings hold how long that takes, 5 to 20 minutes. Press the time left to pause it.

Turn it on under **Daily page** in the settings, behind the gear in the wall's bottom-left corner, and choose a book there. You can also uncomment the `daily` block in `config/dashboard.yaml`. Marquee reads any EPUB, without copy protection, that has an entry under each date, as books of daily meditations do. It keeps the book in `config/books` and sends each screen one day's passage at a time.

- A new day starts at `day_start`, 4 am unless you change it, so a late night still counts as the day before.
- If the wall was left open overnight, a button at the bottom offers the page instead.
- If you leave the page untouched for `untouched` minutes, the wall comes back and the button waits.
- The sun button in the bottom-left corner opens the page again at any time.

`opening` sets how Marquee starts, with or without the daily page: `full`, `short` or `off`.

#### Write into Day One

You can type your journal under the sun and save it to [Day One](https://dayoneapp.com). Marquee hands each entry to Day One's own [command line tool](https://github.com/Automattic/DayOne-Cli), which keeps your sign-in and encryption key. You need Node.js to install it on the PC that runs Marquee:

```bash
npm install -g @dayone/cli
dayone setup
dayone sync
```

The tool signs in with an email and password. If you sign in to Day One with Apple or Google, set a password there first. The sync copies your journals to this PC.

Then open **Daily page** in the settings and pick a journal under **Write in**. You can add a tag, and the passage's title heads each entry unless you turn that off.

- Start typing and the words appear. Everything else fades until you move the mouse. Press **Save** or Ctrl+Enter when you are done, and type again to begin another entry.
- Prefer a pen that day? Leave the screen as it is and write on paper.
- Marquee saves your words to `config/journal.json` as you type, as plain text. It deletes them once Day One has the entry.
- The quote mark beside the title turns on **Passage Response**, for an entry that answers the day's passage. The entry gets the passage's title and quotes the passage at the end. It is off for each new entry.
- With no network, the entry waits on this PC and Marquee tries again.
- Each save makes a new entry. To change one, edit it in Day One.
- Turn on **Have Claude correct the spelling and grammar as you save** and each page is proofread on its way to Day One. You watch the corrections land, and then it goes. This needs [Claude Code](https://claude.com/claude-code) on the same PC, signed in with `claude auth login`, and it uses your Claude subscription rather than an API key. Your page is sent to Claude, so it is off until you turn it on. Claude is told to keep your words and fix only slips. The settings hold that instruction for you to read and change, and Marquee adds a line that asks for the entry alone. Marquee drops any change bigger than a few words. If Claude cannot be reached, the page is saved as you typed it and the screen says why.
- You can only write from the PC that runs Marquee, at `localhost`. The wall shows your word count and nothing you wrote.

### Every day

The `habits` tile lists what you want to do each day. Click one to tick it, click again to undo it. The list clears itself when the next day starts, at the daily page's `day_start` (4 am).

```yaml
- type: habits
  habits:
    - { name: Journal, ticks: timer }
    - { name: Daily reading, ticks: passage }
    - { name: Walk, outside: true, minutes: 30, remind: "11:00" }
```

- Each habit keeps its own streak. One missed day doesn't end it or add to it; two in a row end it. The count at the top of the tile, or the tick button in the wall's bottom-left corner, opens the last twelve weeks. If you forgot to tick something yesterday, you can fix it there.
- `ticks: timer` ticks a habit when the daily page's writing timer runs out, or when you save what you wrote to Day One. `ticks: passage` ticks it when you leave the page after its passage has been up for a minute. You can tick both by hand too.
- The tile stands by, and comes up to remind you of one undone habit from its `remind` time (10 am, or `off`). It asks again every `again` minutes (120) and stops at `quiet` (8 pm). **Later** puts one off for an hour.
- With everything done, the sun comes up on the tile and it takes a bow.

A habit with `outside: true` picks its moment. Marquee reads the hourly forecast, the sunset and your `calendar` tile, waits for a dry, warmer gap that fits `minutes`, and tells you when the snow is due. With 45 minutes or less left to set out and be back before dark, or before the weather turns for the day, it gives you a last call and the time to leave by. In freezing rain, storms or dangerous cold it tells you to stay in. **Heading out** keeps the tile up until you press **I'm back**. It needs `location`, or a clock or weather tile with a place.

Marquee keeps the days in `habits.json` beside `dashboard.yaml`. Rename a habit under **Widgets** in the settings and it keeps its history. If you rename it in the file, set `was` to its old name. Ticking from the wall needs editing turned on.

### Weather

Weather comes from Open-Meteo, which needs no key or account: give it a `latitude` and `longitude`, which any map shows you, and `units: fahrenheit` or `celsius`. Put a `weather:` block with those fields on a clock to show now and today's high and low under the date. On a still wall the director may show off a `large` clock with weather: for its `hold` minutes the time sets smaller beside the weather now and the rest of the tile shows a forecast chart, the next 24 hours as a light line of the temperature every three hours one turn, and the next 10 days as a bar from each day's low to its high the next. `forecast: hourly` or `days` keeps to one, and `forecast: none` keeps the clock as it is. A `weather` tile shows the next 12 hours too, and on a `tall` or `large` tile the next five days. The weather now shows as a small living sky: clouds drift past at three depths, rain and snow fall harder in heavier weather, the sun glows or the moon and stars come out at night, and lightning lights up a storm. A screen set to reduce motion shows the same scene still. The clock keeps its time on screen while the forecast loads or if Open-Meteo is down.

### Stocks

The `stocks` tile lists `symbols` as Yahoo Finance writes them (`AAPL`, `^GSPC`, `BTC-USD`), each with a label of your own if you like: `{ symbol: "^GSPC", label: "S&P 500" }`. Each row shows the day's sparkline against the previous close, the price and the change, in olive or clay, plus any pre-market or after-hours move. `view: crawl` turns the tile into one scrolling line for a long list, `view: ticker` runs that line in a band along the bottom of the screen, and a `small` tile shows the first symbol large. `movers: true` on the rows view offers the movers to the director: on a still wall it shows them in place of your rows for its `hold` minutes, in turn with the other tiles it shows off, and your rows come back after. `view: movers` shows the movers alone: it puts the first symbol across the top with its day, then five stocks trending on Yahoo Finance and the day's five biggest US gainers and losers, each with its change; a wide or tall tile has room for trending alone. Trending leaves out indexes, currencies and crypto. The movers refresh every 5 minutes while the market is open and every 15 when it is shut. The name carries the market's session: pre-market, open, after hours or closed. Quotes refresh every 15 seconds while the market is open, every minute around it and every 15 minutes when it is shut. Click a symbol to open its quote page on Yahoo Finance. Now and then a new Yahoo Finance story about your symbols, under half an hour old, drops in above the rows for five minutes, at most once every 45 minutes; `headlines: false` turns that off. Yahoo needs no key. A symbol it doesn't know shows on its own row and leaves the rest alone.

### Calendar

The `calendar` tile reads ICS feeds and lists today and the days after it, `days` in all (3), each under its name: All day events first, then timed ones by start, with the calendar's name when there are several and the event's place. An event that has ended leaves the list, one on now says Now, and one within the hour counts down. A small tile shows the next event alone; a wide one shows today, or the next day with anything on. Repeating events, their exceptions and moved instances come out right, each in its own time zone, through [ical.js](https://github.com/kewisch/ical.js). In Google Calendar the feed is under Settings, your calendar, Integrate calendar, as the secret address in iCal format. Anyone with that address can read the calendar, so put it in `.env` and write `calendars: [{ name: Home, url: "${CAL_HOME}" }]`; Marquee never sends it to a screen, and a `webcal://` address works too. Feeds refresh every `every` minutes (15). A feed that fails is named at the foot while the others carry on. The tile is on standby by default: it takes turns on the wall while anything is coming up in its days, goes up first for an event added to the next 12 hours, and stays up from `soon` minutes before an event until ten minutes after it starts. With nothing ahead it stays off the wall while the clock says "Nothing on in the next 3 days" under its date. With `show: always` the tile stays up, and with nothing on now and nothing timed in the next twelve hours it counts as idle, so another standby tile may take its place.

### Sports

The `sports` tile follows the `teams` you track, each as its league and ESPN's abbreviation: `nfl/PIT`, `nhl/PIT`, `mlb/PIT`, `nba/BOS`, `college-football/PSU` (or `ncaaf/PSU`), `epl/ARS`, or any ESPN path such as `soccer/ger.1/FCB`. A team can carry a label of your own: `{ league: nhl, team: PIT, label: Pens }`. It is on standby by default, taking turns on the wall with each team's next game and last result. From 15 minutes before a tracked team's game (`before`), it takes the place of an idle tile, with each team on a line beside its logo and score, the clock or quarter on the right and the channel under it. Thirty minutes after the final (`after`), it steps aside and the tile it took comes back. Set `replaces: [tautulli, Markets]` to pick which tiles it may take. Two games at once want a large tile. With `show: always` the tile stays up between games, with each team's next game and its last result, a W in olive or an L in clay. Scores refresh every 20 seconds during a game, every minute as one nears, and every 15 minutes otherwise. Marquee asks ESPN for one scoreboard per league, so ten teams in one league cost one call, and fetches the logos itself so the wall never calls ESPN. Click a game to open it on ESPN. With an edit code set, the Edit button beside the tile's name adds, removes and reorders teams, and Marquee checks a team with ESPN before it saves.

### News

The `news` tile reads any RSS or Atom `feeds`, each a URL or `{ url, name }` to name it yourself. A story newer than `top_minutes` (10 by default) takes the top slot with its first sentence and a countdown to when it leaves; mark a feed `top: false` to keep it out of that slot. Under it, headlines show their source and age, newest first. When two feeds carry the same story it shows once, naming the other feed. Stories older than `max_age` hours (24) drop off, and a feed that fails is named at the foot while the rest carry on. `view: crawl` turns the tile into one scrolling line, which pauses under the mouse. Every crawl on the wall moves at the same speed, 40 px a second, however long its headlines. While a top or breaking story is up, it takes the whole line and holds still, and the headlines crawl again once it leaves. `view: ticker` runs that line in a pill along the bottom of the screen instead of a tile: the grid gets shorter to make room, and `size` no longer applies. A news ticker and a stocks ticker stack, one line each. Feeds refresh every `every` minutes (5). Yahoo's news feed is `https://news.yahoo.com/rss/`, and it names the original publisher, such as Associated Press. A local station's feed often mixes in national stories; `only` on a feed keeps the stories whose address contains one of its entries or whose category is one, so `{ url: ..., only: [/news/local/] }` keeps WPXI's local news, `only: [Local]` TribLive's and `only: [Local News]` KDKA's. A feed's categories are in its XML, in each item's `<category>` tags. `skip` on a feed drops stories whose headline contains one of its words, such as `[Obituary]`, and `max_age` on a feed keeps its stories that many hours instead of the tile's. For your own town, a Google News search makes a feed: `https://news.google.com/rss/search?q=%22Your+Town%22+when:7d&hl=en-US&gl=US&ceid=US:en`, with `max_age: 168` since such stories come days apart. Marquee drops the publisher Google adds to the end of each headline. `prefer: [Your Town, Next Town]` on the tile puts stories that mention one of them, in the headline or the first lines, ahead of the rest for their first 12 hours, so they lead the headlines and the crawl and take the top slot first; after that they take their place by date, so a week of local stories doesn't open every pass of the crawl.

### Search

Start typing anywhere on the wall and search opens with what you typed. Bookmarks, homelab services and tiles that link to their app come first, best match on top, and the last choice searches the web. Enter opens the highlighted one, the arrow keys move, and Escape closes. A `search` tile puts the box on the wall and picks the engine: `google` (the default), `duckduckgo`, `bing`, `brave`, `kagi`, `startpage`, or any URL with `{query}` where the words go, such as a SearXNG instance, named with `engine_name`. Results open in a new tab unless `new_tab: false`. With no search tile, typing opens a floating box that searches Google.

### Homelab status

The `homelab` tile checks each service every 30 seconds from the server and links to it. While everything is up it shows a row of green chips; a service that goes down gets its own card saying what failed and for how long. Any HTTP answer below 500 counts as up, so an app showing its login page is up. Set `check` to test another URL or a plain `host:port`, and `icon` to a [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) name such as `sonarr`. Marquee fetches each icon once and serves it itself.

### Library

The `arr` tile shows how many movies Radarr has, how many series Sonarr has and how many grabs Prowlarr made today, each linking to its app, with what is missing or downloading underneath. A `large` tile adds the next episodes and releases from the Sonarr and Radarr calendars. Give it any of the three apps, each with its `url` and an API key from Settings, General. Put the keys in `.env` and write them as `${SONARR_KEY}`; the server never sends a key to a screen, even one written in the YAML. If one app stops answering, its line says why and the others keep their numbers.

### Downloads

The `qbittorrent` tile shows download speed and each active download with its progress, or "Idle" and how many torrents are seeding. The tile is `small`, `wide` or `large`, never tall, so each download keeps its whole name, wrapped rather than scrolled. A small tile grows to wide for one download and large for two or more. List one or more Web UIs under `clients`, each with its `url` and, unless the Web UI lets Marquee in without a login, a `username` and `password` (keep the password in `.env`). A client that can't connect says why in qBittorrent's own terms, such as "Username or password refused" or "Answered 401: Unauthorized", while the others keep their numbers.

### Plex

The `tautulli` tile reads Plex through Tautulli; Marquee never calls Plex itself. While someone watches it lists each stream with its poster, the viewer, how far in they are, and whether it plays direct or transcodes. Nobody watching, it says "Nothing playing" and how many movies and shows are ready. Give it Tautulli's `url` and its API key (Settings, Web Interface) as `${TAUTULLI_KEY}`, and optionally a `link` for clicks, such as `https://app.plex.tv`. Posters come through Marquee's server, so the key never reaches a screen.

### Pi-hole

The `pihole` tile reads the Pi-hole v6 API: the share of queries blocked over the last 24 hours, the counts, a bar per hour and how many domains are on the blocklist. If someone switches blocking off, the tile says so in clay. Give it the Pi-hole's `url` and its web or app password as `${PIHOLE_PASSWORD}`, or no password if the Pi-hole has none. Marquee keeps one login session and reuses it, since Pi-hole allows only a few at once.

### Proxmox

The `proxmox` tile shows CPU, memory and the fullest storage as bars, with how many guests are running and stopped. A bar above 90% turns clay, and an offline node is named. Make an API token under Datacenter, Permissions, API Tokens, give it the PVEAuditor role on `/` so it can only read, and set `token_id` (such as `marquee@pve!wall`) and `token_secret` as `${PROXMOX_TOKEN_SECRET}`. Proxmox's own certificate is self-signed, so Marquee does not check it unless you set `verify_tls: true`. A cluster shows its nodes together, and a `large` tile lists each one.

### GitHub

The `github` tile shows your contribution streak, how many pull requests merged in the last seven days, and a map of the last 17 weeks with a square per day. A day with nothing yet does not end the streak, and the tile says so in clay until you add something. While a pull request is open, yours anywhere or anyone's on your repositories, a list takes the map's place with each one's state: ready to merge, checks running, checks failed, needs changes or draft. A repository whose default branch fails its checks joins the list. Anything untouched for `stale_days` (14) is only counted, so an abandoned one never crowds out the rest.

Make a fine-grained personal access token under Settings, Developer settings on GitHub, for all your repositories, with read access to Contents, Pull requests, Commit statuses and Actions. Put it in `.env` and write `token: "${GITHUB_TOKEN}"`. `hide` takes repository names that should not be on a wall; their contributions still count. `api` points at a GitHub Enterprise server.

### Lunch Special

The `lunchspecial` tile shows who is playing [LunchSpecial](https://lunchspecial.app): today's players, how many more or fewer games than usual have started by this hour, and each of the last seven days beside the same weekday a week earlier. A `large` tile adds the Special's win rate and five weeks of players. The weekly change takes a colour only when it is too big to be chance, and the days booked ahead turn clay under seven. The tile never names the dish, so it cannot spoil the puzzle.

Put the live site's `/admin` password in `.env` and write `password: "${LUNCHSPECIAL_PASSWORD}"`. It needs LunchSpecial v1.18.0 or later. `url` points at another copy of the site.

### Homebridge

The `homebridge` tile, titled Home, shows your Homebridge locks, doors, windows, blinds, leak, smoke and CO sensors, motion sensors, temperatures, humidity, thermostats, lights, switches, outlets and fans, grouped by the rooms you arranged in the Homebridge UI. A light that is on fills its cell to its brightness. Something open, unlocked, jammed or alarming moves to a clay card at the top that says for how long. Cameras and their doorbells and motion sensors stay off this tile.

Marquee reads them through the Homebridge UI's API, so give it the UI's address (usually port 8581) and a UI user's `username` and `password`, or leave both out when the UI's login is off. A non-admin user is enough, and one without two-factor sign-in is required. Rooms belong to a UI user, so arrange them while signed in as that user. The UI only shares accessories while **Enable UI Accessory Control** is on (Settings, Startup & Environment); it is on by default for `hb-service` installs and off in Docker. `only` and `hide` take accessory names. The tile reads; it never switches anything.

### Cameras

The `protect` tile, titled Cameras, shows your UniFi Protect cameras as snapshots, each in its own 16:9 shape so nothing is cropped. The tile is always square and `large` by default: the featured camera and up to three more in a row below it, with no text under the pictures. When a busy tile needs room, it gives way to `small`, which shows the featured camera alone, and grows back once the wall is quiet. Set `size: small` to keep it small; it then grows to large while something happens. When a camera sees a person, vehicle, animal or package, or your doorbell rings, that camera takes the big frame, its edge turns clay, and a caption says what it saw and when. Its snapshot then refreshes every few seconds until things settle. With more than one camera, a still wall's spotlight moves the big frame from camera to camera.

Marquee talks to the console's Integration API with an API key. Make the key on the console itself (open its address, then Settings, Control Plane, Integrations); a Site Manager key from unifi.ui.com is refused there. Set `key` to `${PROTECT_KEY}`. `url` is the console's own address. Events arrive over a socket the moment Protect sees them; snapshots refresh every `every` seconds (30 by default) while nothing happens. `cameras` picks and orders them by name, `hide` drops some, and `motion` sets what grows the tile: `smart` detections (the default), `all` motion, or `off` for rings only. The console's certificate is self-signed out of the box, so Marquee does not check it unless you set `verify_tls: true`. The tile shows stills, not live video.

### Autocomplete in your editor

`dashboard.schema.json` describes every widget and field. Start `config/dashboard.yaml` with this line, as the example does, and an editor with YAML support (VS Code with Red Hat's YAML extension, for one) suggests widget types and fields, shows each field's default, and underlines a misspelt key or a size that doesn't exist:

```yaml
# yaml-language-server: $schema=../dashboard.schema.json
```

### Edit bookmarks from the wall

Set `MARQUEE_EDIT_CODE` in `.env`. Open the bookmarks widget under **Widgets** in the settings and choose **Edit bookmarks**: paste a link and Marquee fills in the site's name and icon, and you can rename, drag or remove the rest. Each browser asks for the code once, and every change is written into `dashboard.yaml` with your comments kept. Changing the code signs every browser out. Without a code the wall is read-only.

### The widget menu

With an edit code set, the **Widgets** tab of the settings, behind the gear in the bottom-left corner, lists every widget on the page. Switch each one between Always, Standby and Off, and drag a row, or press the arrow keys on its handle, to change the order the wall packs tiles in. Settings opens a form built from the widget's own fields: its size, its name, how often it checks, and for a standby widget whether it takes turns and the tiles it may take the place of, in the order you pick them. Under each name the list says whether a standby widget is up, why, or how far down the line it is, and below it you pick how cluttered the wall may get, from Minimal to Full, and how long each standby tile stays. Markets and Scores open their ticker and team lists from there too, even while the tile is off the wall. A widget's keys sit at the top of its form, each marked saved or missing, and the form never shows one. A field written as `${NAME}` shows as set in `.env`.

**Add a widget** at the foot of the list offers every type. Fill in what the type needs, such as an address, and Marquee puts the tile last on the page and opens its settings, where you paste its key.

Pick a code of 8 characters or more; Marquee warns at startup about a shorter one. Each device gets 5 tries, then waits a minute, and twice as long after each further 5 misses, up to an hour. A device that guesses wrong locks only itself out. Behind a reverse proxy every device shares the proxy's address, so they share one lock.

### Keys and setup

Paste API keys and passwords into the app, on the PC that runs Marquee. The **Setup** tab lists every key your widgets use, and says where to get each one. **Test and save** calls the service with the key first, then writes it to `.env` and points `dashboard.yaml` at it as `${NAME}`. Marquee keeps the old file as `.env.bak` and needs no restart. It never sends a saved key back to a browser, and it takes one only from a browser on the same PC. On a server without a screen, edit `.env` by hand; Marquee rereads it when it changes.

When you open the app and a key is missing, or an update brought a new widget or a feature with a key, a sheet walks you through it. **Not now** puts an item away for good; you can still add it under **Setup**.

One problem in `dashboard.yaml` costs you one tile at most:

| In the file | On the wall |
|---|---|
| A widget with no key yet | Its tile says which key it needs, and a click takes you there |
| A widget type this version doesn't have | No tile. The other widgets carry on |
| A value this version can't use, such as `size: huge` | The setting keeps its default. With no default to use, the tile says what to fix |
| A setting or an `.env` name this version doesn't have | Nothing changes |
| Broken YAML | The last good wall stays up under a red banner |

The settings gear shows a dot when Marquee skipped something, and **Setup** says what. So you can add a setting for a version you haven't installed yet, and it starts to count once you update.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `HOST` | `0.0.0.0` | Address the server binds |
| `MARQUEE_CONFIG` | `config/dashboard.yaml` | Path to the dashboard file. Falls back to the example when yours is missing |
| `MARQUEE_EDIT_CODE` | unset | Turns on editing from the wall: bookmarks, markets, teams, the wallpaper and the widget menu. Unset keeps the wall read-only |
| `MARQUEE_EDIT_OPEN` | unset | `1` lets every browser edit with no code, for building the wall on a machine you trust. Overrides the code; remove it when the wall is built |
| `MARQUEE_EDIT_LOCAL` | `1` in the Windows app, `0` elsewhere | `1` lets a browser on the same machine edit with no code. Leave it off on a server behind a reverse proxy, where every request arrives from the same machine |
| `MARQUEE_HOME` | the folder you start in | Where `config/` and `.env` live. The Windows app uses `%APPDATA%\Marquee` |

## Develop

```bash
npm run dev     # server on :3000 (or the next free port) and Vite on :5173, both reloading on save
npm test        # vitest
npm run check   # tsc
npm run lint    # oxlint
npm run schema  # rewrite dashboard.schema.json after changing a widget's fields
npm run desktop # build, then run the Windows app from this checkout
npm run dist    # build the Windows installer into dist/release
```

Set `MARQUEE_HOME` to a scratch folder when you run `npm run desktop`, so a test run keeps away from your real `%APPDATA%\Marquee`.

## License

MIT
