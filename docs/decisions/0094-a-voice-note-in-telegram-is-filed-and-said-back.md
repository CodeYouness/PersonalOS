# 0094. A voice note sent to Telegram is filed, and what was heard is said back

- **Status** accepted
- **Date** 2026-12-06
- **Builds on** [0093](0093-voice-is-transcribed-on-the-machine.md),
  [0064](0064-telegram-is-a-channel.md), [0068](0068-the-evening-reminder-and-its-reply.md), stage 7
- **Supersedes in part** [0069](0069-a-text-in-the-chat-is-a-capture-or-a-question-and-a-failure-is-said-once.md): a voice note is no longer refused

## Context

Telegram was text only: a voice note got a line pointing to the phone
Shortcut. With voice transcribed on the machine (ADR 0093), the chat is the
easiest place to talk to from the phone -- and the evening reminder is the
moment a spoken answer fits best.

## Decision

- **A voice note is downloaded and kept, then filed.** `getFile` and the
  download, refused past `limits.voiceMaxBytes`; the audio is kept as a voice
  note with origin `telegram` and clientId `telegram:<update id>`, before it
  is read. Kept even with no transcription set up: Telegram forgets an
  unread message in a day, and a kept note is filed later by
  `npm run voice:file`.
- **Filed as a text would be.** A note is a capture; one that replies to an
  evening reminder is that day's open answer, kept as a journal entry and
  read by the small model, linked `derived_from` the note.
- **The reply says what was heard**, then where it went: "Ho sentito:
  «…»". It is the one reply that carries what was sent. A typed sentence is
  on screen as you send it; a spoken one is not, and a mishearing filed
  silently is the failure voice must not have. The words are the ones you
  just said in this chat.
- **Once per update.** A redelivered note finds its capture or journal
  entry and is answered from it; a note kept by a try that died is filed
  without a second download. A lost connection is thrown, so the update
  comes back; a refusal from Telegram (too large, a bad file) is answered,
  since asking again gets the same answer.

## Consequences

- A note that replied to a reminder and could not be transcribed then is
  filed later as a capture, not as that day's answer: the reply is not part
  of the note.
- Photos and files still get the line that points to the Shortcut.
