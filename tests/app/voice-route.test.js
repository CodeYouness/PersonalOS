/**
 * POST /api/voice (ADR 0093): the audio kept, transcribed on this machine,
 * filed as a capture that links back to it. The two programs are stand-ins
 * written here: "ffmpeg" copies its input, "whisper" prints what the file
 * holds -- so a note's bytes are its words.
 */

import { chmod, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/voice/route.js')} */
let route;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/voice/notes.js')} */
let notes;
/** @type {typeof import('@/app/api/voice/question/route.js')} */
let questionRoute;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-voice-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  const ffmpeg = path.join(sandbox, 'fake-ffmpeg');
  const whisper = path.join(sandbox, 'fake-whisper');
  // ffmpeg ... -i <in> ... <out>: copies the input to the output.
  await writeFile(ffmpeg, '#!/bin/sh\nin=""\nprev=""\nfor a in "$@"; do if [ "$prev" = "-i" ]; then in="$a"; fi; prev="$a"; out="$a"; done\ncp "$in" "$out"\n');
  // whisper ... -f <file>: prints the file, or fails when it says FAIL.
  await writeFile(whisper, '#!/bin/sh\nprev=""\nfor a in "$@"; do if [ "$prev" = "-f" ]; then f="$a"; fi; prev="$a"; done\nif grep -q FAIL "$f"; then echo "model not loaded" >&2; exit 1; fi\nif [ ! -s "$f" ] || grep -q "^ *$" "$f"; then echo "[BLANK_AUDIO]"; exit 0; fi\nprintf " "; cat "$f"; echo\n');
  await chmod(ffmpeg, 0o755);
  await chmod(whisper, 0o755);
  process.env.DATA_DIR = sandbox;
  process.env.USER_TIMEZONE = 'Europe/Rome';
  process.env.WHISPER_MODEL = path.join(sandbox, 'ggml-test.bin');
  process.env.WHISPER_CLI = whisper;
  process.env.FFMPEG = ffmpeg;
  delete process.env.ANTHROPIC_API_KEY;
  route = await import('@/app/api/voice/route.js');
  store = await import('@/lib/store.js');
  notes = await import('@/lib/voice/notes.js');
  questionRoute = await import('@/app/api/voice/question/route.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/**
 * @param {string} words what the note "says"
 * @param {Record<string, string>} [fields]
 * @param {string} [type]
 */
function post(words, fields = {}, type = 'audio/webm;codecs=opus') {
  const form = new FormData();
  form.set('audio', new Blob([words], { type }), 'note');
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return route.POST(new Request('http://localhost/api/voice', { method: 'POST', body: form }));
}

describe('POST /api/voice', () => {
  it('keeps the audio, files its words as a capture and links the capture to the note', async () => {
    const response = await post('call Marta about the invoice tomorrow');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ outcome: 'filed', text: 'call Marta about the invoice tomorrow' });
    expect(body.receipt.destination).toBeTruthy();

    const [note] = await store.getVoiceNotes();
    expect(note).toMatchObject({ id: body.noteId, mediaType: 'audio/webm', origin: 'bar', failure: null });
    expect(note.filedAt).not.toBeNull();
    expect(note.file).toMatch(/^\d{4}\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]+\.webm$/);
    expect(await readFile(path.join(sandbox, 'voice', note.file), 'utf8')).toBe('call Marta about the invoice tomorrow');

    const capture = (await store.getCaptures()).find((entry) => entry.text === 'call Marta about the invoice tomorrow');
    expect(capture?.clientId).toBe('voice:' + note.id);
    const links = await store.getLinks({ from: String(capture?.id) });
    expect(links.some((link) => link.from === capture?.id && link.to === note.id && link.rel === 'derived_from')).toBe(true);
  });

  it('files a resent note once, with no second transcription', async () => {
    const first = await (await post('buy bread', { clientId: 'rec-1' })).json();
    const again = await (await post('buy bread', { clientId: 'rec-1' })).json();
    expect(again).toMatchObject({ outcome: 'filed', text: 'buy bread', noteId: first.noteId });
    expect((await store.getCaptures()).filter((entry) => entry.text === 'buy bread')).toHaveLength(1);
    expect(await store.getVoiceNotes()).toHaveLength(1);
  });

  it('keeps a note it could not transcribe, and files it on a later try', async () => {
    const body = await (await post('FAIL then pay the rent')).json();
    expect(body).toMatchObject({ outcome: 'kept', reason: 'failed' });
    expect(body.error).toMatch(/model not loaded/);
    const capturesBefore = (await store.getCaptures()).length;
    const [kept] = await store.getVoiceNotes();
    expect(kept).toMatchObject({ filedAt: null });
    expect(kept.failure).toMatch(/model not loaded/);

    const results = await notes.fileWaitingVoiceNotes({ transcribe: async () => ({ ok: true, text: 'pay the rent' }) });
    expect(results).toMatchObject([{ outcome: 'filed', text: 'pay the rent' }]);
    expect((await store.getCaptures()).length).toBe(capturesBefore + 1);
    const [filed] = await store.getVoiceNotes();
    expect(filed.filedAt).not.toBeNull();
    expect(filed.failure).toBeNull();
    expect(await notes.fileWaitingVoiceNotes()).toEqual([]);
  });

  it('keeps a note where nothing was said, and files nothing', async () => {
    const before = (await store.getCaptures()).length;
    const body = await (await post('   ')).json();
    expect(body).toMatchObject({ outcome: 'kept', reason: 'empty' });
    expect((await store.getCaptures()).length).toBe(before);
    expect(await store.getVoiceNotes()).toHaveLength(1);
  });

  it('refuses what is not a voice note before writing anything', async () => {
    expect((await post('x', {}, 'video/mp4')).status).toBe(415);
    expect((await post('')).status).toBe(400);
    expect((await post('x', { origin: 'fax' })).status).toBe(400);
    expect((await post('x', { saidAt: 'yesterday' })).status).toBe(400);
    expect(await store.getVoiceNotes()).toEqual([]);
  });
});

describe('POST /api/voice/question (ADR 0095)', () => {
  /** @param {string} words */
  function ask(words, type = 'audio/mp4') {
    const form = new FormData();
    form.set('audio', new Blob([words], { type }), 'question');
    return questionRoute.POST(new Request('http://localhost/api/voice/question', { method: 'POST', body: form }));
  }

  it('answers with the words heard, and keeps nothing', async () => {
    const captures = (await store.getCaptures()).length;
    const { readdir } = await import('node:fs/promises');
    const kept = async () => (await readdir(path.join(sandbox, 'voice'), { recursive: true }).catch(() => [])).length;
    const before = await kept();
    const response = await ask('how much did I spend this week');
    expect(await response.json()).toEqual({ text: 'how much did I spend this week' });
    expect(await store.getVoiceNotes()).toEqual([]);
    expect((await store.getCaptures()).length).toBe(captures);
    expect(await kept()).toBe(before);
  });

  it('says why when nothing could be heard, and refuses what is not audio', async () => {
    expect(await (await ask('FAIL')).json()).toMatchObject({ reason: 'failed' });
    expect(await (await ask('  ')).json()).toMatchObject({ reason: 'empty' });
    expect((await ask('x', 'text/plain')).status).toBe(415);
  });
});
