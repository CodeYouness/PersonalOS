# PersonalOS

A personal dashboard for one person: tasks, calendar, finances, habits, and a
journal. You say a thing once, typed or spoken, and the app decides where it
belongs and files it. When you ask a question, it answers from your own data
and cites the record behind each claim.

> **Single user, local only.** There are no accounts and no login. `npm run dev`
> and `npm run serve` listen on `127.0.0.1` only, and the app is not meant to
> be deployed on a public address.
> There is no hosted demo: to try it, run it on your machine with the demo
> data below.

> **Status: in use, still changing.** Capture, the daily check-in, the
> journal, finances, habits, the weekly review, search, Telegram and voice are
> built. See [docs/roadmap.md](docs/roadmap.md) for what is done and what is
> next.

## What it does

- **Capture.** One sentence becomes a task, a meal, a transaction, an
  appointment or a goal, among others. A model classifies it; without an API
  key, keyword rules do. A wrong filing can be undone or refiled.
- **Ask.** Questions are answered from your records, with a source for each
  claim. Without an API key this feature is off.
- **Daily check-in and weekly review.** Habits, mood, energy and time, then a
  review whose figures are computed from the records.
- **Money.** Bank statements are imported with a dry run first, categorised,
  and read as spending, income and net worth over time.
- **Telegram and phone (optional).** A bot for one chat, and capture from the
  phone over a private Tailscale network with a token.
- **Voice (optional).** Voice notes are transcribed on the machine with
  whisper.cpp.

## Getting started

```bash
nvm use                # Node 22
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. It starts on demo data, with no API key.

Nothing in `.env.local` is required. Each variable switches on the feature
described next to it.

## Your data

| File | What it is |
| --- | --- |
| `data/seed.json` | Demo content. Versioned, never written to. |
| `data/personalos.json` | Your data. Git-ignored, created from the seed when missing. |

- **Keep it outside the repository.** `npm run data:move` moves it and prints
  the `DATA_DIR` line to set.
- **Storage is JSON by default.** SQLite is available with
  `PERSONALOS_STORAGE=sqlite`; `npm run data:convert-storage` converts in
  either direction.
- **`npm run data:reset` goes back to the demo content.** It makes a backup
  first. It is a factory reset, not an undo.

**What leaves your machine.** Nothing, until you switch on a feature that
needs an outside service. With `ANTHROPIC_API_KEY` set, what a model call needs
is sent to the Anthropic API: the text you capture, a journal entry you ask it
to read, your check-in answer, the week's records for the coach's reading,
bank movement descriptions to categorise, and the records needed to answer a
question. With the Telegram bot on, your messages and voice notes go through
Telegram.
Calendar and broker syncs only read from the service you connect.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (refuses while `serve` runs) |
| `npm run serve` | Production build on your real data, local only, with the scheduled jobs |
| `npm run verify` | Lint, typecheck, tests and build: the gate for any change |
| `npm test` | Tests only |
| `npm run check:secrets` | Fails if personal data or a credential is tracked |

## How it is built

Next.js, React and plain JavaScript checked by the TypeScript compiler. About
4,000 tests run on Vitest.

- **One way in and out of the data.** Every read and write goes through
  `lib/store.js`, which delegates to a storage adapter. The same contract
  tests run on JSON and on SQLite.
- **No lost updates.** Writes go through a queue, because two simultaneous
  requests used to overwrite each other
  ([ADR 0011](docs/decisions/0011-writes-are-serialised-in-process.md)).
- **A model per kind of call.** Each type of call has its own model setting.
  Filing a capture moved to a smaller model for 95% less per capture, with 28
  of 32 test phrases correct instead of 29
  ([ADR 0030](docs/decisions/0030-each-model-call-has-its-own-model.md)).

More in [docs/architecture.md](docs/architecture.md), and the reason behind
each choice in [docs/decisions/](docs/decisions).

## Built with an AI agent

This project is written with a coding agent, from written specs and decision
records. [CLAUDE.md](CLAUDE.md) is the brief the agent works from.

## Credits

Started from the guide *PersonalOS* by Giuseppe Castagna. See
[docs/spec-source.md](docs/spec-source.md).

## License

MIT. See [LICENSE](LICENSE).
