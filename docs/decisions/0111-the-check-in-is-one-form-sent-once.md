# 0111. The check-in is one form, sent once

- **Status** accepted
- **Date** 2026-12-31
- **Amends** [0103](0103-the-check-in-is-answered-by-tapping-in-the-chat.md) (the reminder's two buttons, when a form is configured)
- **Builds on** [0064](0064-telegram-is-a-channel.md), [0068](0068-the-evening-reminder-and-its-reply.md)

## Context

Telegram keeps a tap for up to a day, so none is lost with the lid closed.
But ADR 0103 asks one question at a time, and the next one is shown by the
Mac: asleep on battery it is awake under a minute in every five to nine, so
an evening of a dozen taps took as many wakes. An always-on server was
weighed and put aside by the user: the finances and the journal would leave
the house, and it is one more thing to keep up.

## Decision

- **A button fixed under the chat opens the whole check-in on one screen**,
  a Telegram Mini App (`telegram-form/`). It is filled in and sent once, with
  the Mac asleep, and filed at the next wake.
- **The page is static and knows nothing of mine.** What it asks travels in
  the button's address after the `#`, which a browser never sends to the host
  of a page. What it is told goes back through Telegram (`sendData`, 4096
  bytes at most), which only a keyboard's button may do.
- **It carries a rule, not an evening**: habits with their weekdays, and the
  appointments of yesterday, today and tomorrow. The page works out the day in
  the user's zone, and opens on the day just ended until five in the morning.
- **The check-in's own rules answer.** `lib/telegram/form.js` files what the
  day still asks through `answerCheckin`. What was left empty changes
  nothing, a habit unticked never undoes one ticked in the app, and a form
  delivered twice is filed once.
- **The button is renewed** by the evening reminder, by the reply to every
  form, and by `/checkin`.
- **Off without `TELEGRAM_FORM_URL`**, or when Telegram refuses the button:
  the reminder then has the two buttons of ADR 0103, which stays whole.

## Alternatives considered

- **A Cloudflare Worker that answers for the Mac.** It would also send the
  reminder on time, but it copies the check-in's rules to a second place,
  holds the answers there, and takes the channel off long polling.
- **One poll per question.** The phone shows a vote at once, but there is no
  poll for time by area or for a reason that depends on another answer.
- **All the buttons in one message.** They do not show what was chosen until
  the Mac answers.

## Consequences

- Habit and appointment names pass through Telegram with every reminder, no
  longer only after a tap. The chat does not show them.
- An answer waits up to a day. With the Mac off or offline for longer it is
  lost: Telegram drops it.
- The reminder still needs the Mac awake, so it can be late. The button does
  not wait for it.
- A habit added today is in the form from the next renewed button.
- The page loads Telegram's own script from telegram.org, as every Mini App
  does.
