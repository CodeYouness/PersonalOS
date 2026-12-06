# 0093. Voice is transcribed on the machine, and the audio is kept

- **Status** accepted
- **Date** 2026-12-06
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("push-to-talk and voice notes first"), stage 7

## Context

Stage 7 adds voice: a voice note, or the microphone in the capture bar,
becomes a capture as a typed sentence does. Something has to turn speech
into words, and a voice note is an original that rule 2 ("capture never
fails") and rule 7 ("the original is never lost") cover as much as a typed
sentence.

## Decision

- **whisper.cpp on the Mac** reads a note: `ffmpeg` converts what was
  recorded -- WebM, MP4, Ogg, MP3, WAV -- into 16 kHz mono WAV, and
  `whisper-cli` writes the words. Both are run without a shell. Nothing is
  sent to a service, nothing is paid, and the voice of a diary does not
  leave the machine. `WHISPER_MODEL` names the model file;
  `WHISPER_LANGUAGE` is `auto` unless set (Italian and English are both
  spoken here). No model file means voice is off.
- **The audio is kept first.** The bytes are written under
  `<DATA_DIR>/voice/YYYY/YYYY-MM-DD/` and recorded as a **voice note**
  (schema 32, `voiceNotes`) before anything reads them. A transcription that
  is not set up, fails or hears nothing leaves the note kept and unfiled,
  with why; `npm run voice:file` files every note still waiting. The backup
  copies the folder; `data:move` moves it with the rest.
- **The words are a capture**, filed by `fileCapture` like any other
  sentence, with the note's `clientId` -- or `voice:<note id>` when the
  surface sent none -- so a resend or a second try files once. The capture
  links to its note, `derived_from`. The words are stored once, as the
  capture's text.
- **`POST /api/voice`** takes a form with the audio and the capture route's
  `origin`, `saidAt` and `clientId`, behind the phone gate.

## Alternatives considered

- **A paid transcription API** (OpenAI, Deepgram, ElevenLabs). Better on a
  noisy street, and a cent a minute, but every word of the journal goes to
  a third party, and it is one more key. whisper's large-v3-turbo model is
  good in Italian and fast on Apple Silicon.
- **The browser's speech recognition.** Free, but Chrome sends the audio to
  Google, Safari's quality varies, and it keeps no audio: a misheard
  sentence cannot be heard again.
- **Transcribing in the browser** (whisper in WebAssembly). A few hundred
  megabytes to download into each browser, and the phone's Shortcut and
  Telegram would still need the server.

## Consequences

- The Mac needs `brew install whisper-cpp ffmpeg` and a model file
  (`docs/development.md`, Voice).
- The audio is personal data, kept in the data directory and never in the
  repository; it grows by a few megabytes a week of notes.
- A note is filed when it arrives, inside the request: a long one holds the
  request while it is read, up to `limits.voiceTranscribeTimeoutMs`.
