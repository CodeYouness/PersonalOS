# 0096. What only you can do on the Mac is said, with the command to paste

- **Status** accepted
- **Date** 2026-12-07
- **Builds on** [0063](0063-every-run-is-recorded.md),
  [0079](0079-jarvis-first-step.md), [0040](0040-home-shows-what-needs-you.md)

## Context

Several parts run on their own and stop when they need you: the Scalable
login expires (`sc` exits 20, the run is `failed` with `needs-login`), the
nightly backup is `skipped` while `PERSONALOS_BACKUP_DIR` is unset, the
calendar sync is skipped without its iCal address, the bot is off without
its two lines, voice notes wait without a whisper model. The run log said
so, as a reason in a table; what to do about it was in
`docs/development.md`, and you had to know where to look. You asked for one
place that says "run `sc login` in Terminal".

## Decision

- **Your move** is a list derived on each read (`yourMoves`,
  `lib/domain/derive/your-moves.js`) from saved values only (rule 3): the
  newest run of each schedule, the voice notes not filed yet, and which
  settings are present -- never their values. Nothing is run to find out:
  whether `sc` is installed is what the last sync said, not a check made
  while a page loads.
- **A move is a fix or a set-up.** A fix is something that ran and needs
  you (a login, a failed sync, a failed backup, notes waiting); a set-up is
  a part that never ran because a setting is missing. Fixes come first.
- **Each move says what was seen and gives the exact lines** to paste in
  Terminal: `cd` to the folder the server runs from, the change, and the
  server restarted (`launchctl kickstart -k`) or, around a script that
  writes, stopped and started again (ADR 0011). A step that waits for you,
  such as `sc login` opening the browser, is a step of its own, so pasting
  the next one never answers it. No `#` comments: zsh does not take one at
  the prompt. A setting is appended with `printf '\n%s\n'`, so it lands on
  a line of its own whatever the file ends with. A value only you have --
  the iCal address, the key -- is asked at the prompt (`read -r`, which
  bash and zsh both take) on the last line of its block, so you paste the
  block unchanged and no pasted line answers the prompt.
- **Nothing is ticked off.** A move disappears when the next run works or
  the setting is in place. There is no state to store and none to get
  wrong.
- **Where:** listed in full on Jarvis, above the schedules
  (`/jarvis#your-move`), with a Copy button per block; counted in Home's
  Needs you as "On the Mac", in the danger colour while any is a fix.

## Consequences

- A new schedule, setting or way of failing that needs you adds its move in
  `yourMoves` and a test; the run log's reasons (`RUN_REASONS`) are what it
  reads, so a new reason worth acting on belongs there first.
- The commands assume the launchd agent of `docs/development.md`. Run with
  plain `npm run serve` instead, `launchctl` finds nothing to restart and
  says so; the rest of the lines still apply.
- An update of `sc` itself is not seen: the version is printed by `sc`, not
  saved by a run.
