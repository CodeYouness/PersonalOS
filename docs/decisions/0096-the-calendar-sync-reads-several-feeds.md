# 0096. The calendar sync reads several feeds as one run

- **Status** accepted
- **Date** 2026-12-07
- **Builds on** [0014](0014-calendar-syncs-in-appointment-data-survives-it-disappearing.md), [0010](0010-integrations-sync-in-rather-than-call-out.md)

## Context

The sync read one iCal address, `GOOGLE_CALENDAR_ICAL_URL`. A Google secret
address covers one calendar, not the account: the appointments of the
other calendars of the same account, and of any calendar kept elsewhere,
never arrived. On the Mac the first address set was of a calendar that held
nothing, and the sync reported 0 appointments while the Calendar app showed
a full week.

## Decision

- **`GOOGLE_CALENDAR_ICAL_URL` takes one or more addresses**, separated by
  spaces, commas or new lines. One address still works as before. The name
  stays, so no `.env.local` has to change.
- **A `webcal://` address is read as `https://`**: it is what iCloud and
  most calendar apps hand out for a published or subscribed calendar.
- **All feeds are one run.** Every feed is fetched first; one that fails
  fails the run before anything is written. Syncing the rest alone would
  read every appointment of the failed feed as dropped by the source and
  delete it. An appointment is dropped only when no feed carries it.
- **An address is named by its position, never its value**, in a refused
  variable and in a failed fetch: each address is a password, and both
  messages end up in the run log.
- **The source stays `google-calendar`.** Appointments already synced keep
  their `origin`, and the event UID, unique across calendars, is the
  `externalId` whatever feed it came from.
- `npm run check:secrets` also refuses an iCloud published address.

## Consequences

Adding a calendar is adding its address to the line and nothing else. A
calendar shared into two feeds is written once, its UID being the same.
