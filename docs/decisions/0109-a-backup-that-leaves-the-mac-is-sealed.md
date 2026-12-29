# 0109. A backup that leaves the Mac is sealed

- **Status** accepted
- **Date** 2026-12-29
- **Builds on** [0085](0085-personal-data-outside-the-repository.md) and the nightly backup (#288)

## Context

The nightly backup copied the data to a folder in the home directory, on the
disk the data is on, in the clear. A broken or lost Mac takes both. The copy
has to be somewhere else, and nothing is to be paid for it: a folder that a
free cloud client syncs. That folder is somebody else's disk, and the data is
every sentence, the journal and the money.

## Decision

- **`PERSONALOS_BACKUP_KEY` seals the backup.** With it set, every file of a
  backup is encrypted with AES-256-GCM under a key stretched from it with
  scrypt, and the folder holds only `*.sealed` files and a note on how to
  open them. `lib/seal.js` gives the format, byte by byte.
- **Node's own crypto, no dependency and no outside tool.** The day a backup
  is needed, nothing else should need installing.
- **Nothing in the clear touches the destination.** The copy is put together
  beside the data and sealed across; a synced folder uploads whatever lands
  in it, staging folders included.
- **A sealed copy is opened again before the run counts.** Each file is
  unsealed and compared with its original, so a copy that would not restore
  fails that night, in the run log and on Telegram.
- **A folder a day stays the unit.** Names, retention and pruning are
  unchanged; file and folder names inside are not hidden.
- **Restoring is a command that never touches the data.**
  `npm run backup:restore` opens a copy into an empty folder, or with
  `--check` into a temporary one it then removes. Putting files back stays a
  step by hand, with the server stopped.
- **The server talks to no cloud.** The client on the Mac moves the folder;
  the app only writes files.

## Alternatives considered

- **An archive per day (`tar` + `gpg` or `age`).** One file hides the names
  too, but needs a tool installed on the day of the restore, and a process
  spawned from the server each night.
- **A cloud API from the server.** Credentials, a dependency and a network
  call in the backup, to do what a folder already does.
- **An encrypted disk image.** macOS only, and mounted means readable.
- **Leaving it in the clear in the synced folder.** The provider, and anyone
  who gets into that account, reads the net worth.

## Consequences

- **Whoever loses the key loses every copy.** It lives in `.env.local` on the
  Mac that may be the one lost, so a second copy of it must exist elsewhere.
  No code can check that; the docs and the setup steps say it.
- File names and sizes are visible to the provider: a day's voice notes by
  their dates, a statement by its name.
- Changing the key leaves old copies sealed with the old one.
- A copy made with no key is still in the clear; `backupsSealed` in the run
  says which it was.
