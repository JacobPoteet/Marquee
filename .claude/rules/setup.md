---
paths:
  - "src/server/setup.ts"
  - "src/server/env-*.ts"
  - "src/server/features.ts"
  - "src/server/config.ts"
  - "src/client/Setup.tsx"
  - "src/client/AddWidget.tsx"
  - "src/widgets/*/provider.ts"
  - "src/widgets/catalog.ts"
---

# Keys and setup

| Rule | Why |
|---|---|
| A new secret gets an entry in its provider's `keys`: what it is called, where to get it, its name in `.env`. A widget that shows the rest when one part fails also gives `failed`, so a test of that key can fail. A key no widget owns goes in `features.ts`, with a `check` | The app asks for it once the update lands, tests it and saves it |
| The browser names a place, such as `github:token`, and the server picks the variable. Names in `SETTINGS` are refused | `MARQUEE_CLAUDE` names a program to run, and no web page should choose one |
| A missing key makes a problem of kind `key`, never `value`, and nothing drops the part of the widget that holds it | An edit may leave a key for later. It may not add a bad value |
| `Unready.given` holds what the file says, with unknown names and secrets out of it | It goes to every screen |
| Rows that hold a key (`keyed`) match by their own fields before their place in the list | A password must not follow a row to another address |
| `setup.json` lists what someone has seen. A new widget type or feature is an offer until its id is in there, so keep ids as they are | A renamed id offers the same thing twice |
| The setup sheet comes up once, as the app opens. Anything that turns up later gets the gear's dot and its own tile | The wall is for looking at |
