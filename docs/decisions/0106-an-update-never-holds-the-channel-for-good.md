# 0106. An update never holds the channel for good

- **Status** accepted
- **Date** 2026-12-29
- **Amends** [0064](0064-telegram-is-a-channel.md) ("a `handle` or a send that fails leaves the update unacknowledged")
- **Builds on** [0069](0069-a-text-in-the-chat-is-a-capture-or-a-question-and-a-failure-is-said-once.md), [0103](0103-the-check-in-is-answered-by-tapping-in-the-chat.md)

## Context

An update is acknowledged only after it was handled and answered, so a
process that dies in between gets it again (ADR 0064). The other side of that
rule was not bounded: an update whose handling or reply failed every time was
never acknowledged. Telegram keeps it for a day, every later message waits
behind it, and each try ran the handler again.

A review reproduced it with the real channel and a transport that refuses a
text over 4096 characters, Telegram's limit for one message: seven polls,
seven calls of the handler for the same question, the next message never
handled. A question's answer can be that long -- twelve statements, 3000
tokens -- and its handler asks the model over the whole archive, so the
channel would have been silent for a day while a paid call was made every
minute.

## Decision

- **A reply is worked out once.** What the handler answered is kept, in
  memory, until it is sent. A send that failed is tried again with the same
  words; the handler is not called a second time for that update.
- **A reply longer than one message is sent as several**, cut at a line
  break when there is one.
- **A reply Telegram refuses is passed over.** A 4xx other than 429 is
  refused again however often it is asked: it is logged and the update is
  acknowledged, as a tap's edit already was (ADR 0103).
- **An update that keeps failing is given up on.** After
  `limits.telegramUpdateMaxTries` failed tries the chat is told once, in a
  fixed line that carries nothing of the message, and the update is
  acknowledged.
- **Telegram being out of reach is never counted.** No answer, 429 and a
  server error are cured by waiting, and a Mac asleep with its lid closed
  meets them every night.

## Alternatives considered

- **Truncating a long reply.** An answer cut short reads as the whole answer.
- **Keeping the tries and the replies in the store.** A restart then would
  not call the handler again either. A capture and a journal entry are
  already filed once per update by their `clientId`; only a question is asked
  again after a restart, once. Not worth a schema change.
- **Never giving up.** That is the bug.

## Consequences

- A message can now go unhandled: one whose handler failed five times in a
  row. It is said in the chat, the message is still there to send again, and
  the error is in the server's log.
- A reply Telegram refused is not seen. What it answered for was done: the
  capture is in the log, and a question can be asked again.
- A long answer arrives as two or three messages.
