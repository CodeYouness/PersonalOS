/**
 * A voice note read into words on this machine (ADR 0093): ffmpeg, then
 * whisper.cpp, each run without a shell.
 */

import { describe, expect, it } from 'vitest';

import { transcribe, wordsOf } from '@/lib/voice/transcribe.js';

const settings = { whisperModel: '/models/ggml-small.bin', whisperCli: 'whisper-cli', ffmpeg: 'ffmpeg', language: 'it' };

describe('wordsOf', () => {
  it('joins the segments and drops what is not speech', () => {
    expect(wordsOf(' Comprato il pane,\n e il latte.\n[BLANK_AUDIO]\n (music)\n')).toBe('Comprato il pane, e il latte.');
    expect(wordsOf('[BLANK_AUDIO]\n')).toBe('');
  });
});

describe('transcribe', () => {
  it('converts with ffmpeg, then reads with the model and the language set', async () => {
    /** @type {{ program: string, args: string[] }[]} */
    const calls = [];
    const result = await transcribe('/data/voice/2026/2026-12-06/a.webm', {
      settings,
      run: async (program, args) => {
        calls.push({ program, args });
        return program === 'whisper-cli' ? ' Chiamare Marta domani.\n' : '';
      },
    });
    expect(result).toEqual({ ok: true, text: 'Chiamare Marta domani.' });
    expect(calls.map((call) => call.program)).toEqual(['ffmpeg', 'whisper-cli']);
    const [convert, read] = calls;
    expect(convert.args).toContain('/data/voice/2026/2026-12-06/a.webm');
    const wav = convert.args[convert.args.length - 1];
    expect(wav.endsWith('.wav')).toBe(true);
    expect(read.args).toEqual(['-m', '/models/ggml-small.bin', '-l', 'it', '-nt', '-np', '-f', wav]);
  });

  it('is not configured without a model file, and runs nothing', async () => {
    let ran = false;
    const result = await transcribe('a.webm', {
      settings: { ...settings, whisperModel: null },
      run: async () => {
        ran = true;
        return '';
      },
    });
    expect(result).toMatchObject({ ok: false, reason: 'not-configured' });
    expect(ran).toBe(false);
  });

  it('fails, without rejecting, when a program fails', async () => {
    const result = await transcribe('a.webm', {
      settings,
      run: async (program) => {
        if (program === 'ffmpeg') throw new Error('ffmpeg failed: Invalid data found when processing input');
        return '';
      },
    });
    expect(result).toEqual({ ok: false, reason: 'failed', error: 'ffmpeg failed: Invalid data found when processing input' });
  });
});
