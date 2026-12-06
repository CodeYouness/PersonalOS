# 0095. A question asked aloud is answered aloud, by a voice on the machine

- **Status** accepted
- **Date** 2026-12-06
- **Builds on** [0093](0093-voice-is-transcribed-on-the-machine.md),
  [0028](0028-a-question-is-asked-on-purpose-and-never-stored.md), stage 7

## Context

The last part of stage 7 is speech out. The one thing worth hearing rather
than reading is an answer: you ask while doing something else, and want the
answer without looking. A question can only be heard if it can be asked
aloud first.

## Decision

- **The microphone in Ask mode records a question.** `POST
  /api/voice/question` transcribes it as a voice note is (ADR 0093) and
  answers with the words; the bar then asks them as if typed. Nothing is
  kept: a question is never stored (ADR 0028), so neither is the audio it
  was asked in, which lives in a scratch folder for the length of the
  request.
- **Its answer is read aloud as it arrives**, and any answer has **Read
  aloud** beside it. The statements are read in order; citations are not.
- **Only a voice on the machine reads.** The browser's speech synthesis,
  with a `localService` voice in the reader's language (the Mac's own
  Italian and English voices). A network voice -- Chrome's Google voices --
  would send the answer, which carries your data, to be spoken. No local
  voice, no button.

## Alternatives considered

- **A paid voice** (ElevenLabs, OpenAI). More natural, a few cents an
  answer, and every answer leaves the machine. Not worth it for a few
  sentences read in your own kitchen.
- **macOS `say` on the server.** Speaks from the Mac, not from the phone
  or the tab you asked in.
- **Spoken replies in Telegram.** A voice message back for each answer:
  slower to take in than the text already sent, and the text is already
  there. Not built.

## Consequences

- Asking aloud needs transcription set up; without it the bar says so.
- What is read depends on the voices installed; System Settings ›
  Accessibility › Spoken Content adds better Italian ones.
