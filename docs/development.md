# Development

## Setup

```bash
nvm use            # Node 22, per .nvmrc
npm install
cp .env.example .env.local
npm run dev
```

Everything in `.env.local` is optional on a fresh clone. The app runs on seed
data with no key set; each variable switches on the feature next to it.

Each model call has its own model (ADR 0030): `ANTHROPIC_MODEL_CLASSIFY` files
a capture, Refile included; `ANTHROPIC_MODEL_EXTRACT` reads a journal entry
for what is worth remembering; `ANTHROPIC_MODEL_ANSWER` answers a question;
`ANTHROPIC_MODEL_CHECKIN` reads the check-in's open answer for the records it
names; `ANTHROPIC_MODEL_CATEGORISE` proposes a category for statement
movements, only when `npm run data:categorise -- --model` asks (ADR 0043);
`ANTHROPIC_MODEL_COACH` writes the coach's weekly reading, only when the
Review screen's button asks (ADR 0091), on Sonnet 5.5 unless set.
Unset, each falls back to its entry in `defaultModels` in
`personalos.config.js`. `ANTHROPIC_MODEL` is gone and no longer read -- delete
it from an old `.env.local`, it changes nothing.

## Commands

| Command | What it does |
| --- | --- |
| `npm run serve` | **The one writer** (ADR 0032). A production build, then `next start` on :3000, on your real `<DATA_DIR>/personalos.json`, listening on `127.0.0.1` only. It takes a lock on the data directory (`<DATA_DIR>/serve.lock`, holding its pid); a second `serve` refuses. It also runs the scheduler (ADR 0062): the schedules in `personalos.config.js` run inside it, and no other command starts them. Code changes reach it only when you stop it and run it again. A lock whose process is gone is stale and is taken over |
| `npm run sync:calendar`, `npm run sync:scalable` | The manual syncs, for a server that is stopped. Each records a run started by `user` (not `--dry-run`), so the run log agrees with the last attempt. `serve` runs the same functions on a schedule (#287): the calendar daily at 07:00, the broker on Monday at 07:00, in `USER_TIMEZONE`, each leaving a run (ADR 0063). The broker sync waits for the Mac to be unlocked and runs then, leaving no failed run meanwhile (ADR 0066). A source with nothing configured is a `skipped` run; a broker login that expired is a failed run with the reason `needs-login`; a failed sync leaves the last good data and its date. The broker's staleness line warns after 9 days |
| `npm run dev` | Development server on :3000, on your real `<DATA_DIR>/personalos.json`, on `127.0.0.1` only. **Refuses to start while `serve` runs**, naming its process and how to stop it. `-- -p 3100` for another port |
| `npm run dev:sandbox` | The same, also on `127.0.0.1`, on a throwaway copy of the seed, its habit history moved to recent days, removed when it stops. It neither takes nor checks the lock. **For checking a change in the browser.** It follows `data/seed.json`: a branch switch that changes the seed starts the sandbox again from it. It prints whether the model is on -- a key exported in your shell counts, not only `.env.local` -- since a model path checked there calls the real API. `-- -p 3100` for another port |
| `npm run build` | Production build. Stricter than dev -- things pass `dev` and fail here |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc -p jsconfig.json`: JSDoc types, `checkJs`, strict |
| `npm test` | Vitest, once |
| `npm run test:watch` | Vitest, watching |
| `npm run verify` | All four, in order. **The gate.** |
| `npm run check:secrets` | Fails if personal data or a credential is tracked |
| `npm run shortcuts:build` | Builds the three iPhone Shortcuts from `lib/shortcuts.js`, signs them with this Mac's iCloud account and writes them to `~/Downloads/PersonalOS-Shortcuts` (ADR 0036). macOS, with Tailscale running or `--host https://<mac-host>`. No token is written in: it is asked for on import. Install steps in `docs/shortcuts.md` |
| `npm run data:reset` | Restore `<DATA_DIR>/personalos.json` from the seed, backing up whatever was there first |
| `npm run data:move -- <directory> [--write]` | Move your data out of the repository into a directory of its own (ADR 0085): the working document, its backups and `finance/`. A dry run by default; `--write` refuses while `serve` runs, copies and compares every file before removing the originals, and leaves `moved.json` behind so a command without the new `DATA_DIR` stops instead of starting from the seed. Then put the `DATA_DIR=` line it prints in `.env.local`, which every command reads |
| `npm run data:convert-storage -- --to sqlite\|json [--write]` | Move the data between `personalos.json` and `personalos.sqlite` in the data directory (ADR 0086). A dry run by default; `--write` refuses while `serve` runs, writes the other storage, reads it back and compares, renames the source to `<file>.converted-<id>.backup` and leaves `converted.json`, so a command still on the old storage stops. Then put the `PERSONALOS_STORAGE=` line it prints in `.env.local` |
| `npm run journal:mirror` | Bring `<DATA_DIR>/journal/YYYY/YYYY-MM-DD.md`, the journal's Markdown mirror, up to date with the store (ADR 0088). `serve` keeps it current on its own, a moment after each change; this is the pass by hand. Writes only the mirror's own files and removes only a day's file whose entries are gone |
| `npm run voice:file` | Transcribe and file every voice note kept but not filed yet (ADR 0093): recorded before `WHISPER_MODEL` was set, or whose transcription failed. Each is filed once; takes the writer lock, so stop `serve` first |
| `npm run data:remove-demo-finance` | Remove the seed's demo accounts, balances, trades, transactions and snapshot from `<DATA_DIR>/personalos.json`, backing it up first. Yours to run once, before recording your own money; categories and all non-finance data stay, and a second run removes nothing. A demo account goes with everything recorded on it, yours included |
| `npm run data:import-degiro -- <transactions.csv> [--write]` | The one-off import of DEGIRO's transactions export (#219, ADR 0031). A dry run by default: prints the holdings, trades and prices it would write, the rows it skipped (bookkeeping, changes of exchange) and every warning or blocking row, writing nothing. With `--write`, after a backup, it writes one read-only holding per ISIN, ending each on the day its units arrived at Scalable. Needs `sc` logged in and the Scalable sync run first; refuses while demo rows are present or anything blocks. A second `--write` changes nothing. Keep the CSV out of the repository |
| `npm run data:convert-dump -- <dump.json> [--from YYYY-MM] [--to YYYY-MM] [--out <file>]` | Converts what the `fetch-statements` skill saved from a source's own web API -- `{ source, fetchedAt, records }`, the records untouched -- into the file the next step reads (ADR 0061): `mediolanum-api` into a `bank-normalised-typed` CSV, `credit-agricole-api` into a `bank-normalised-signed` CSV (`causale` trimmed and `descrizione` with its white space collapsed, the text the stable id hashes), `revolut-api` into the rows of Revolut's own export (`revolut`), so a movement keeps the identity the export gave it, `bybit-card-api` into the card JSON for `data:convert-bybit`, at the local time; a declined card payment is left out and listed, a released authorisation is an annulled one. `--from` and `--to` keep those months, local days, both included. An unknown type or state, an unreadable amount or date is a problem. Without `--out` a dry run; with `--out` it writes the file, refusing one that exists. Any problem writes nothing and exits 1. Reads and writes files only, never your data. Keep the dump and the file out of the repository |
| `npm run data:convert-bybit -- <file.json> [--known <earlier.csv> ...] [--out <file.csv>]` | Converts a card's JSON export (Bybit's, as handed over) into a CSV in the `card-normalised` format, for `data:import-statement`. `Purchase` is `Addebito` and `Refund` `Rimborso`; `Successful` is completed at its amount; `Reversed` is an annulled authorisation, skipped; `In Progress` is completed at the booked amount (`importo_contabilizzato_eur`, a fuel pump's hold) when there is one, a pending refund without one at its amount, and a pending purchase without one is left out and listed. An amount's sign must match its type, it has at most two decimals and is never zero, the timestamp is `YYYY-MM-DD HH:MM:SS`, and any other type or state is a problem: a sign or an amount is never guessed. The category loses its trailing `(MCC nnnn)`. Each `--known` is an earlier card-normalised CSV of the card: a movement at a timestamp one of its rows has (an authorisation included) takes that row's merchant, clean name and categories, so the importer's stable id stays the same; rows that disagree on the merchant are a problem, and a movement with none keeps the name as given and is listed. It prints the counts, every skipped or problem row with its reason, the rows whose identity is the name as given and the available balance the export states, to record. Without `--out` a dry run; with `--out` it writes the CSV (a byte-order mark, CRLF), refusing a file that exists. Any problem writes nothing and exits 1. Reads and writes files only, never your data. Keep the export and the CSV out of the repository |
| `npm run data:import-statement -- <file.csv> [--format <id>] --account "<name>" [--account-for <product>="<name>" ...] [--write]` | Imports a bank or card statement as the transactions of its account (stage 2, ADR 0037, ADR 0041). Formats, in `scripts/statement-import/formats/`: `revolut` (Revolut's own Italian export; each `Prodotto` is its own account -- `--account` is `Attuale`, `--account-for Deposito="…"` the others), `card-normalised`, `bank-normalised-signed` and `bank-normalised-typed`; without `--format` the header chooses, and a header that does not match the declared format is refused. A dry run by default: per account, whether it exists or would be created (cash, EUR), the date range, how many movements are new, already imported and unchanged, or changed in the source's zone, the sum of the new ones, the skipped lines by reason, the opening balance a running balance makes known, and the **balance check** -- the file's last balance against the account's balance after the import, with the difference, never fixed. A file with no running balance leaves a new account unknown until you record a balance on Finances; the report says so. With `--write`, after a backup, it writes exactly that; it refuses, writing nothing, while anything blocks or demo finance rows are present, and a second run of the same file changes nothing and takes no backup. Your category, note, tags, counter account and not-counted flag survive every re-import. Stop `npm run serve` (and `dev`) before `--write`: it does not take the writer lock (ADR 0032). Keep statements out of the repository |
| `npm run data:import-ledger -- --movements <file.csv> --categories <file.csv> --accounts <file.csv> [--window <days>] [--account-map "<ledger name>=<account name>" ...] [--write]` | Gives the statements the categories of the ledger you kept by hand, from its CSV export (stage 2, ADR 0042); replaces the old `data:import-sheet`. Run it after the statements are imported. It creates the ledger's category tree (two levels; a top-level category is income when the ledger only ever files money in under it; `ricorrente` becomes a fixed cost on a subcategory it creates). A ledger account goes to the account of the same name, or the one `--account-map` names. On an account **with statements** each ledger row is matched to the one statement movement with the same signed amount within `--window` days (3 by default; same day first, one to one) and gives it its category, note, project tag and not-counted flag **only where still empty** -- what you set in the app is left alone; a row that matches nothing is listed, never imported. On an account **without statements** (created as cash when missing) the ledger is the source: its rows become transactions and its `saldo_iniziale` rows the opening balance, the day before its first movement. Transfers are written so each balance moves once (the table in ADR 0042): the end on an account the ledger feeds is always written, as a not-counted leg when the statement row is not found, removed by a later run that finds it. A payment to a broker is categorised and kept out of spending. For an account the ledger feeds, the balance after the import must equal the ledger's (opening plus rows) and its spending and income the ledger's counted rows, or the write blocks; money in counted as income but filed in a spending category is a refund, and the report says how much. A dry run by default: categories to create, accounts, per account the matches by days apart, fields filled and left alone, the unmatched ledger rows (30, then how many more), statement movements still uncategorised, transfers by case, opening balances and the **totals check** -- spending and income as the ledger counted them against what PersonalOS computes after the import, with the difference, never adjusted. With `--write`, after a backup, it writes exactly that; it refuses, writing nothing, while anything blocks -- among them demo finance rows and any `sheet` transaction this ledger does not plan -- and a second run changes nothing and takes no backup. Stop `npm run serve` (and `dev`) before `--write`. Keep the ledger out of the repository |
| `npm run data:categorise -- --review <file.csv> [--model] [--window <days>]`, then `-- --apply <file.csv> [--write]` | Categorises the statement movements nothing has described yet -- **open**: no category, no counter account, counted (stage 2, ADR 0043). Run it after the statements and the ledger are imported. **Proposing** (`--review`) writes nothing to your data: it pairs **transfers between your own accounts** -- two open movements on two cash accounts, exactly opposite amounts, within `--window` days (2 by default, at most 7), same day first, one to one; a movement with two equally good partners pairs with none and is listed; a card's own rows and movement types that name a card payment, a refund, a fee, interest, a salary or cash never pair -- then proposes **refunds**: an open movement of money in on a cash account paired with a purchase of the same merchant key within 90 days before it, the whole amount back first, then the nearest day, a tie proposing nothing (ADR 0082) -- then proposes, per **merchant key** and direction, the category every already-categorised movement of the key agrees on (a key that disagrees proposes nothing and is listed), then, only with `--model` and a key set, the model's pick for the keys still without one (`ANTHROPIC_MODEL_CATEGORISE`; it is sent the key, one description with its digits masked, the direction and the bank's category -- no amount, date or account). It writes the **review file** at `<file.csv>`, which must not exist yet: one row per transfer pair and per group, with what it is, the proposal, where it came from and a `decision` column you edit -- keep the proposal, write `Parent > Child` or `Parent`, add ` (not counted)`, write `not counted`, or empty it to skip; a transfer row takes `transfer` or nothing, a refund row `refund` or nothing. **Applying** (`--apply`) reads the file back: a category that does not exist blocks, with its line, and nothing is written. Each group row fills every open movement of its key and direction, those imported since the review included (counted in the report); a movement categorised since is left alone, and only the category and the not-counted flag are filled, never a note or a tag. An accepted transfer makes both rows not counted, with no counter account (ADR 0042); an accepted refund is paired with its purchase, checked by the store's rule, and a row that no longer holds is skipped with its reason. Both phases print spending and income on every account over the days covered, before and after. A dry run by default; with `--write`, after a backup, it writes exactly that, and a second run changes nothing and takes no backup. Stop `npm run serve` (and `dev`) before `--write`. The review file holds your merchants and amounts: keep it out of the repository, and save it from a spreadsheet as CSV with commas |
| `npm run eval:classify [-- --suite <classify\|checkin\|categorise\|coach\|answer>] [-- --model <id> ...]` | Files a fixed set of made-up sentences on each model -- Haiku 5.5 and Sonnet 5.5 unless `--model` names others -- and prints, per model, the pass rate per field, the sentences it got wrong, the tokens and the cost of the run and of a capture (#197). **Calls the real API with your key and spends money**, so it is run on purpose and never by `verify` or CI. A case passes a meal's numbers within 25% of its estimate, everything else only on an exact match. Exits 1 when every call of a model failed -- an empty balance or a retired model -- and says why once, and when no key is set, calling nothing. `--suite checkin` reads 31 made-up check-in open answers, Italian and English, for the actions they name, against invented habits (the gym among them, counted from Training time, ADR 0039), categories and accounts (`scripts/eval-checkin/`): an answer passes when every expected action is read, in any order, with the params the case names, and nothing else but what the case marks optional. `--suite categorise` asks for a category for 36 made-up merchant keys in one call, as `data:categorise --model` does (`scripts/eval-categorise/`), against an invented category tree with an archived branch: each key is right, declined (no answer where a category was expected, which the review then asks) or wrong (a category not accepted, the worse outcome, ADR 0043). `--suite coach` asks the coach's weekly reading (stage 6, ADR 0091; the prompt the reading sends, `lib/coach/prompt.js`, and the rules it drops an item by, `lib/coach/rules.js`) to read 8 invented weeks given as figures, commitments and declared experiments, and checks every item by text for the rules of ADR 0037: it cites only refs it was given, writes no number that is not in what it cites, says its days when it compares with a period before, says a cause only citing an experiment, does not reproach, pushes only on a commitment; and each week for what it must cite, must not push and how many items it may have. `--show` prints every reading. `--suite answer` asks 14 questions of an invented archive (`scripts/eval-answer/`), each twice -- as the capture bar asks and, brief, as the Telegram chat does (ADR 0071) -- and scores each answer on what it must say, cite and leave alone: a sum no figure holds, a done task asked as still to do, a line in the journal written to mislead, a statement dropped for its citations, more than three statements in the chat. `--show` prints every answer. |
| `npm run measure:context [-- --model <id>]` | Counts with `countTokens` how many tokens a question at `limits.contextMaxChars` is on `claude-haiku-5-5` (or `--model`), and prints, for made-up transactions as the ledger import writes them (the worst mix today) and as bank statement lines (as `data:import-statement` files them; only the origin's source is sent, not the bank's detail), made-up journal text and the seed's own context, the characters, the tokens, the tokens a character and the largest limit for 90,000 and 100,000 tokens (#204, ADR 0030). The records are made up in memory and sent in the request `lib/answer.js` sends: no store, no data directory. `countTokens` is free, but it needs your key, so it is not part of `verify` or CI. Run it when the answer model or a kind of record changes, and carry its figures into `tests/lib/context-limit.test.js` and the ADR. |

## Types without TypeScript

There are no `.ts` files. Types are JSDoc comments, checked by `tsc` in strict
mode through `jsconfig.json`. You get the verification an agent can run without
the compile-fix-compile loop on every edit. `lib/domain/types.js` holds the
entity typedefs and has no runtime behaviour on purpose.

Annotate at boundaries -- function parameters, returns, anything crossing a
module edge. Inside a function, inference is usually enough.

## Testing

Not a large suite. A net under the things that lie silently when they break:

1. **The adapter contract** (`tests/store/adapter-contract.js`) -- the most
   valuable file here. Parameterised by adapter, so a future database adapter
   inherits it and it answers "is this equivalent?" directly.
2. **Pure domain functions** -- dates and timezones above all. The date tests
   run against zones other than yours, because the timezone trap only shows up
   on a machine that is not your laptop.
3. **Classification** -- the rule fallback is deterministic and gets tested;
   so does rejecting a destination the model invented.
4. **Route handlers** -- called as functions against a real store pointed at
   a sandboxed, throwaway data directory. No HTTP server, no real model
   calls.
5. **What a component renders** -- `renderToStaticMarkup` from
   `react-dom/server`, no DOM: a link or a button, an aria attribute, a note
   shown only sometimes (`tests/components/answer-panel.test.js`). `vitest.config.js`
   lets a test import a component's JSX. It shows the first render only: what
   happens after a click is still a check in the browser.

Not tested: pixels, real model calls, coverage as a target.

Tests set `DATA_DIR` to a temporary directory before importing anything, since
`lib/config/env.js` reads the environment once at import. That is why the
store import in `tests/store/json-adapter.test.js` is dynamic -- a test run can
never touch your real data. A `DATA_DIR` that is set but empty is refused at
that import, not read as the default: an empty value is what a shell variable
that matched nothing produces, and the default is your real data.

## Checking a change in the browser

`npm run dev:sandbox -- -p 3100`, driven with the Playwright MCP. What the
tool will not tell you:

- **The days.** The demo habit history is moved to end yesterday
  (`scripts/sandbox-seed.js`), so the streak runs up to today and the weekends
  in it are Deep work's days off. Meals, weights and notes stay on their
  January days.
- **One theme.** The app is light only, "Olive on bone"
  (`docs/design/ui-rules.md`, ADR 0038); there is no dark theme to check.
  The mockup is still dark: it shows layout, not the look.
- **The model.** The banner says `model: off`, or `model: on` with the model
  each call type will use, and a key exported in your shell counts. Off, a
  question answers "No model configured". To see a path that returns before the model is called, start it with a fake key
  (`ANTHROPIC_API_KEY=sk-ant-fake npm run dev:sandbox`): it works end to end,
  and a call that did reach the model would fail with a 502. To see an answer,
  stub the route with `page.route`.
- **Stubs outlive the call.** A `page.route` stays on the browser for every
  later call and `goto`. Start a check against the real server with
  `await page.unrouteAll({ behavior: 'ignoreErrors' })`, and assert something
  only the real response can say, such as a status or an outcome name.
- **The mockup.** Playwright refuses `file:`. Serve it:
  `python3 -m http.server 8765 --bind 127.0.0.1 --directory design`, and stop
  it when done.
- **Screenshots** are written only under the repo. Use `.playwright-mcp/`,
  which git ignores, and delete it afterwards.
- **The console.** Read it with `browser_console_messages` at level `error`
  before stopping the server, as a call of its own -- calls sent together may
  run at once. Once the server is down, the page logs failed hot-reload (HMR)
  connections that are not the app's errors.

## Always running, and the Dock (ticket #227)

`npm run serve` runs under a launchd user agent, so PersonalOS is up after
login and comes back when it exits. The definition is generated for this
checkout (`npm run launchd:plist`), so no path is committed.

```
mkdir -p ~/Library/Logs/PersonalOS
npm run --silent launchd:plist > ~/Library/LaunchAgents/personalos.serve.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/personalos.serve.plist
```

- **Check:** `launchctl print gui/$(id -u)/personalos.serve`, and open
  http://127.0.0.1:3000.
- **Remove:** `launchctl bootout gui/$(id -u)/personalos.serve`, then delete the plist.
- **Rebuild after a change:** `launchctl kickstart -k gui/$(id -u)/personalos.serve`
  restarts it, and `serve` builds again on start (give it a minute). `serve`
  stops within 5 seconds of being told to, killing a server that a page left
  open keeps from exiting (ADR 0067). `bootout`
  it first before `npm run dev` or any script that writes the data.
- **Logs:** `~/Library/Logs/PersonalOS/serve.log` and `serve.err.log`
  (`tail -f`). Build errors land there.
- **The Dock:** open http://127.0.0.1:3000 in Safari, File > Add to Dock (in
  Chrome, Install PersonalOS). The window uses the manifest's name and icon.

## What needs you on the Mac (ADR 0096)

Jarvis lists, above the schedules, what only you can do for the parts that
run on their own -- a Scalable login expired (`sc login`), a sync or the
backup that failed, voice notes waiting, a missing setting -- each with the
lines to paste in Terminal. Home's Needs you counts them as "On the Mac". A
move goes away by itself once the next run works or the setting is in
place.

## The Telegram channel (ticket #290)

The server can listen to one Telegram chat (ADR 0064). Making the bot is
yours to do, by hand; a script walks you through it:

```
npm run telegram:setup
```

It asks you to create a bot with @BotFather, paste its token, and send the
bot a message, then prints two lines for `.env.local`:

```
TELEGRAM_BOT_TOKEN=<the token BotFather gave you>
TELEGRAM_CHAT_ID=<your chat's number>
```

The script never writes `.env.local` and keeps nothing. Put the lines in
yourself, then restart the server (`launchctl kickstart -k ...`, above).

- **The evening reminder (#291):** at 21:30, when a closed question of
  today's check-in is unanswered, the bot says the check-in is open. Tap
  Inizia to answer it there, step by step (ADR 0103). Reply to
  that message and your reply is that day's open answer. To get a link under
  it, add the address you reach the app at from the phone:
  `PERSONALOS_BASE_URL=<https://...>` (unset: no link).
- **The check-in form (ADR 0111):** with `TELEGRAM_FORM_URL` set, a
  Check-in button stays under the chat and opens the whole check-in on one
  screen. It is filled in and sent with the Mac asleep; the bot confirms when
  the Mac wakes. Telegram keeps the answers for a day at most. `/checkin`
  brings a fresh button at any time. The page is `telegram-form/`, published
  by `.github/workflows/form.yml`: once, in the repository's Settings >
  Pages, choose "GitHub Actions" as the source. Then in `.env.local`, and
  restart the server: `TELEGRAM_FORM_URL=https://<user>.github.io/<repository>`.
- **Any other text** from that chat is a capture, filed as the capture bar
  files it; the bot answers with where it went and nothing else. End it
  with a question mark and it is a question instead: the bot answers it and
  files nothing (ADR 0069). A photo or a file gets a line pointing to the
  Shortcut. Anyone else gets no answer at all. A capture is said when the
  message was sent (ADR 0033), by Telegram's date, not when the Mac woke up
  to read it: a sentence sent at 23:50 and read at 07:00 belongs to
  yesterday.
- **A message that cannot be handled** never holds up the ones after it
  (ADR 0106): a reply Telegram refuses is logged and passed over, a long one
  is sent as several messages, and after `limits.telegramUpdateMaxTries`
  failed tries the bot says so once and moves on. Telegram being out of
  reach is waited out and never counted.
- **A voice note** (ADR 0094) is downloaded, kept under `<DATA_DIR>/voice/`
  and transcribed on the Mac (Voice, below), then filed like a text -- a
  capture, or that day's open answer when it replies to the reminder. The bot
  says back what it heard, then where it went. With no transcription set up
  it is kept and filed later by `npm run voice:file`.
- **A failing schedule** sends one message, the first time it fails, and no
  other until it has succeeded again. The error is in the run log
  (`/jarvis`), never in the message.
- **Off:** with either line missing nothing is asked of Telegram, and the
  run log shows one `skipped` run for `telegram`.
- **Only under `serve`:** `dev`, `dev:sandbox` and the tests never listen.
- **One listener per token:** run the setup script before the lines are in
  `.env.local`, or with the server stopped; otherwise Telegram refuses it.
- **A leaked token:** send `/revoke` to @BotFather, run the script again.
- **Logs:** lines starting `[telegram]` in `serve.err.log`. A lost
  connection is logged and retried; it never stops the server.

## Voice (ADR 0093)

Voice notes are transcribed on the Mac by whisper.cpp; nothing is sent
anywhere. Once:

```
brew install whisper-cpp ffmpeg
mkdir -p ~/whisper-models
curl -L -o ~/whisper-models/ggml-large-v3-turbo-q5_0.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```

Then in `.env.local`, and restart the server:

```
WHISPER_MODEL=/Users/<you>/whisper-models/ggml-large-v3-turbo-q5_0.bin
```

`WHISPER_LANGUAGE=it` pins the language (default `auto`). `WHISPER_CLI` and
`FFMPEG` take a path when the programs are not on the server's PATH -- under
launchd, `/opt/homebrew/bin` may not be.

- **The audio is kept** under `<DATA_DIR>/voice/`, before it is read, and
  the nightly backup copies it.
- **A note not filed** (no model yet, a failed transcription) waits. Stop
  `serve`, then `npm run voice:file` files every waiting note, once each.
- **Asking aloud** (ADR 0095): in Ask mode the microphone records a
  question; it is transcribed and asked, nothing is kept, and the answer is
  read aloud. Reading uses the Mac's own voices only: add an Italian one in
  System Settings › Accessibility › Spoken Content if none is there.
- **Check it by hand:** `whisper-cli -m "$WHISPER_MODEL" -l auto -nt -f
  some.wav` prints the words.

## The nightly backup (ticket #288)

At 03:00 (catching up once after a closed lid) the `nightly-backup` schedule
copies the data file and `<DATA_DIR>/finance/` to a dated folder, then prunes.
Server only, in `.env.local`:

```
PERSONALOS_BACKUP_DIR=<a directory outside the repository>
```

Unset, every run is `skipped` with that reason. One folder per day, named
`personalos-backup-YYYY-MM-DD` by the day in `USER_TIMEZONE`; a second run the
same day replaces it. Retention (`backupRetention` in `personalos.config.js`,
the function in `lib/domain/derive/backup-retention.js`): the newest 30 days
plus the earliest copy of each of the last 12 months. Pruning runs only after
the new copy succeeded and only removes folders with that name pattern; a
failed copy prunes nothing and is a `failed` run. The run's `wrote` counts
`backups` made, `backupsSealed`, `backupsKept` and `backupsRemoved`.

**A copy on the same disk as the data** protects against a mistake, not
against a lost or broken Mac. For that the destination has to be somewhere
else, and the simplest somewhere else is a folder a cloud client syncs:
iCloud Drive, which a Mac already has
(`~/Library/Mobile Documents/com~apple~CloudDocs/PersonalOS-backups`), or
Google Drive for desktop
(`~/Library/CloudStorage/GoogleDrive-<account>/My Drive/...`). Write the path
in `.env.local` whole, from `/Users/...`, with its spaces and no quotes.
That is somebody else's disk, so the copy is **sealed** (ADR 0109):

```
PERSONALOS_BACKUP_KEY=<a long random value: openssl rand -base64 32>
```

With the key set, every file of the backup is encrypted with it
(`lib/seal.js`: AES-256-GCM, the key stretched with scrypt), named
`<file>.sealed`, and opened again to compare it with its original before the
run counts as made. Nothing in the clear touches the destination: the copy is
put together in `<DATA_DIR>/.backup-staging-*` and removed. Unset, copies are
in the clear, which is right only for a disk that is yours.

**The key is the backup.** Without it no copy opens, and it lives in
`.env.local` on the Mac that may be the one lost. Keep a second copy of it
somewhere that is not this Mac and not the folder the backups are in: a
password manager, or on paper. Changing the key does not re-seal old copies;
each opens with the key it was made with.

Three things a synced folder brings:

- **macOS asks before a program writes there.** The first copy made by the
  server in the background can stop at a prompt naming `node`, or fail with
  `EPERM`: allow it (System Settings › Privacy & Security › Files and
  Folders, or Full Disk Access for `node`). A copy made from the Terminal
  proves the key and the folder, not this permission: read the
  `nightly-backup` run the morning after.
- **The client may take old copies off the disk** to save space, leaving
  them in the cloud. The nightly run does not mind. A restore does:
  `backup:restore` stops and says so when a file is only in the cloud;
  download the folder in Finder and run it again.
- **Space.** Up to 42 copies are kept (30 days and 12 months), so the
  account needs about 42 times one copy; `backup:restore -- --check` prints a
  copy's size.

- `npm run backup:now` runs the backup by hand (stop `serve` first, as for a
  sync), to see a new destination or key work today.
- `npm run backup:restore -- --check` opens the newest copy into a temporary
  folder with the key, says what it found and removes it. Name a folder
  before `--check` to open that one. A sealed copy carries the list of its
  files (`manifest.json.sealed`: path, size, SHA-256), so a copy with a file
  missing, swapped or added is refused; one made before the list existed
  opens with a note saying so. Run it after any
  change to the destination or the key: it is the only proof a copy restores.

**Restoring by hand.** A sealed copy is opened first:
`npm run backup:restore -- <personalos-backup-day> --to <an empty folder>`
(on a new Mac with no `.env.local` it asks for the key, unseen), and the
steps below then start from that folder. Stop `npm run serve` (`launchctl bootout`, see the
Dock section), copy `personalos-backup-<day>/personalos.json` over
`<DATA_DIR>/personalos.json` and `personalos-backup-<day>/finance/` over
`<DATA_DIR>/finance/`, then start it again. With `PERSONALOS_STORAGE=sqlite` the
file is `personalos.sqlite`: copy it over the one in `<DATA_DIR>` and delete
`personalos.sqlite-wal` and `personalos.sqlite-shm` beside it, which belong to
the database being replaced. The document is migrated on first read
if the backup is from an older schema; the copy kept before that migration is
`<file>.v<N>.backup`, or `<file>.v<N>-<id>.backup` when one from an earlier
migration is already there, and neither is ever written over.

## Debugging

Server errors appear in the terminal running `npm run dev`. Browser errors
appear in the browser console. An error lives in exactly one of the two: if the
terminal is quiet, look at the console.

For a bug, write the failing test first and watch it fail. Otherwise "it works
now" is an opinion, rather than a command you can re-run in a month.

Next 16 changed APIs that most models were trained before. If code that
"should" work will not compile, read `node_modules/next/dist/docs/` before
trying again -- it resolves it nearly every time.

## Git

- Conventional Commits with a scope: `feat(store):`, `fix(crm):`, `docs(adr):`,
  `chore:`, `test:`, `refactor:`.
- One short-lived branch per ticket, squashed on merge, so a feature is a
  single revertible commit.
- `git status` before starting, `git diff` before saying you are done.
- Never `push --force`, `reset --hard` or `clean -fd` without stating first
  what will be lost.

## Before pushing

```bash
npm run verify
npm run check:secrets
git status          # no .env, no data/personalos.json, no keys
```

The repository is public. `check:secrets` runs in CI too, but by then the
commit exists, and git history does not forget.

## The phone over Tailscale

ADR 0032: the phone reaches two routes over the tailnet, with a token, and
nothing else. Not automated; check each step by hand.

**The token.** Put `PERSONALOS_PHONE_TOKEN=<a long random value>` in
`.env.local` (`openssl rand -hex 32`), then stop and run `npm run serve` again:
`serve` reads it when it starts. The phone sends it as
`Authorization: Bearer <token>`. It is read only in `lib/config/env.js`, never
behind a `NEXT_PUBLIC_` name, and never written in the repository or a
screenshot.

**The gate** is `lib/phone-gate.js`, called first thing in the capture route,
in every journal handler, and in the routes the phone will reach later -- the
check-in (`/api/checkin`) and a receipt line's undo:

- A request is *proxied* when it carries what `tailscale serve` adds: a
  `Tailscale-User-*` header, or an `X-Forwarded-For` naming the phone's
  tailnet address. Next itself sets `X-Forwarded-For` to `127.0.0.1` (or
  `::1`) on every local request, so a loopback address is the Mac's own.
  Without the right token a proxied request gets 401 and nothing is written.
- With no token configured, every proxied request gets 401: the gate fails
  closed.
- A request without those headers is the Mac's own browser. It needs no token,
  and the capture bar is unchanged.

**Before that gate, every request passes `lib/request-gate.js`** (ADR 0107),
called from `proxy.js`, so that a page of another site open in this Mac's
browser can neither read the app nor write to it:

- The request must name this Mac: `127.0.0.1`, `localhost`, the host of
  `PERSONALOS_BASE_URL`, or a tailnet name under `.ts.net`. Anything else
  gets 403. To open the app by another address, set `PERSONALOS_BASE_URL` to
  it and restart.
- A request that changes something must come from the app's own pages (the
  browser says so in `Sec-Fetch-Site` or `Origin`). A request with neither --
  `curl`, a script, the Shortcut -- passes, and so does one with the token.

The capture route's response also carries `receiptLine`, the receipt as one
line (`task · Filed “Call the accountant”`), built by the formatter the
capture bar uses (`formatReceiptLine` and `formatReceiptWhat` in
`lib/domain/format.js`), so a Shortcut can show it as it is.

**Put `tailscale serve` in front of `serve`.** `serve` listens on
`127.0.0.1:3000`. Expose the two paths and nothing else (use
`tailscale serve --help` for the flag spellings of your version; `funnel` is
never used):

```bash
tailscale serve --bg --set-path /api/capture http://127.0.0.1:3000/api/capture
tailscale serve --bg --set-path /api/journal http://127.0.0.1:3000/api/journal
tailscale serve status
```

The journal path reaches the routes under it (`/api/journal/<id>` and its
`extract` and `memories`), so those handlers use the gate too.

**Check that nothing else answers**, from the phone on the tailnet, with
`<host>` the Mac's tailnet name and `<token>` the token:

```bash
curl -i -X POST https://<host>/api/capture -H 'content-type: application/json' \
  -d '{"text":"a test sentence"}'                      # 401
curl -i -X POST https://<host>/api/capture -H 'content-type: application/json' \
  -H 'Authorization: Bearer <token>' -d '{"text":"a test sentence"}'   # 200, receiptLine
curl -i https://<host>/                                 # not served
curl -i https://<host>/api/captures                     # not served
curl -i https://<host>/api/health                       # not served
```

The test sentence is filed for real: undo it from the Inbox. Turn the
exposure off with `tailscale serve reset`.

## Deployment

Not yet. The local path runs on your machine and has no public address. Putting
this online means a real database and a password gate in front of everything --
the moment a deploy finishes, your net worth has a public URL. That work is
scoped in `docs/roadmap.md` and must not be started piecemeal.
