# 0103. The check-in is answered by tapping in the chat

- **Status** accepted
- **Date** 2026-12-25
- **Amends** [0068](0068-the-evening-reminder-and-its-reply.md) ("the closed questions stay in the app")
- **Builds on** [0064](0064-telegram-is-a-channel.md), [0037](0037-jarvis-the-check-in-is-the-product.md)

## Context

The reminder reaches the phone, and the check-in could not be finished
there: a reply files habits and time when the model reads them in it, never
mood or energy, which are given by tap, and the panel is only on the Mac. So
the message that asks for the check-in arrived where it could not be done.

## Decision

- **The reminder has two buttons**, Inizia and Stasera no. Each tap edits
  that same message to the next step -- habits, why not, appointments, mood,
  energy, time -- skipping what the day already says. The evening is one
  message, so a reply to it is still that day's open answer.
- **The check-in's own rules answer.** `lib/telegram/checkin.js` reads
  `questionsFor` and files through `answerCheckin`; no model is reached
  (`tests/lint/checkin-no-model.test.js`).
- **A button carries its day and its whole answer**, never "the other way
  round". Nothing is kept between taps: a tap delivered twice is filed once,
  and one on last night's message answers last night.
- **A counter's tap is its target.** Another count is said in the app or in
  a reply. One already past its target is never lowered.
- **One reason for every habit left**, or none: Avanti leaves them open.
- **The reminder still says nothing of mine.** Its buttons are fixed words;
  habits and appointments are named only after a tap, which is me asking.
- **Annulla ultimo** takes back an answer filed alone, through the action
  registry. A reason given to several habits is corrected in the app.
- **A refusal from Telegram does not stop the loop.** An edit or a notice it
  refuses is logged and passed over, since the answer is already filed; a
  call it never answered is tried again.

## Alternatives considered

- **Opening the panel to the phone.** It puts every screen behind the gate
  of ADR 0032 for the sake of a dozen taps.
- **A message per question.** A chat full of old buttons each evening.
- **Letting the model read mood off the reply.** ADR 0037 keeps the two
  readings a tap, never a guess.

## Consequences

- Habit and appointment names now pass through Telegram's servers, as an
  answer to a question already did (ADR 0069).
- The check-in still starts from the reminder: with the Mac asleep all
  evening there is no message to tap.
