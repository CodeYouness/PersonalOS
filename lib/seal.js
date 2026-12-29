/**
 * Sealing a backup (ADR 0109): a file encrypted so that the folder it is in
 * can be handed to somebody else's disk -- a synced cloud folder -- and read
 * by nobody without the key.
 *
 * A sealed file is, in order:
 *
 *   6 bytes   the mark `PSOS1\n`
 *   16 bytes  the salt the key was stretched with
 *   12 bytes  the nonce
 *   n bytes   the file, AES-256-GCM
 *   16 bytes  the authentication tag
 *
 * The key is scrypt(passphrase, salt), 32 bytes, with the cost below. A file
 * changed by a single bit, cut short, or opened with another passphrase
 * fails at the tag: `unseal` never leaves a file that is not the original.
 *
 * Node's own crypto, no dependency: the day a backup is needed is the day
 * nothing else should need installing.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

/**
 * The list a sealed backup carries of its own files (`manifest.json.sealed`
 * at its root): `{ version: 1, files: [{ path, bytes, sha256 }] }`, paths
 * with `/`. Each sealed file proves itself; only the list can say one is
 * missing.
 */
export const MANIFEST_FILE = 'manifest.json';

/**
 * @param {string} file
 * @returns {Promise<string>} its SHA-256, in hex
 */
export async function fileDigest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** What a sealed file's name ends with. */
export const SEALED_SUFFIX = '.sealed';

/** The fewest characters a key may have: shorter can be guessed against a stolen copy. */
export const KEY_MIN_CHARS = 24;

const MARK = Buffer.from('PSOS1\n', 'latin1');
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MARK.length + SALT_BYTES + NONCE_BYTES;
/** scrypt's cost: 2^15 with 8 and 1 takes 32 MB and about a tenth of a second, once per backup. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/**
 * @param {string} passphrase
 * @param {Buffer} salt
 * @returns {Promise<Buffer>}
 */
function stretch(passphrase, salt) {
  return new Promise((resolve, reject) => {
    scrypt(passphrase.normalize('NFKC'), salt, 32, SCRYPT, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/**
 * Why a key cannot be used, or null when it can. Says nothing of the key
 * itself: the message ends up in a run's reason.
 *
 * @param {string} passphrase
 * @returns {string | null}
 */
export function keyProblem(passphrase) {
  return passphrase.length < KEY_MIN_CHARS ? 'PERSONALOS_BACKUP_KEY is shorter than ' + KEY_MIN_CHARS + ' characters' : null;
}

/**
 * A sealer for one backup: the key is stretched once, with a salt of its
 * own, and every file gets its own nonce.
 *
 * @param {string} passphrase
 * @returns {Promise<(source: string, target: string) => Promise<void>>}
 */
export async function createSealer(passphrase) {
  const problem = keyProblem(passphrase);
  if (problem !== null) throw new Error(problem);
  const salt = randomBytes(SALT_BYTES);
  const key = await stretch(passphrase, salt);
  return async function seal(source, target) {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const out = createWriteStream(target, { flags: 'wx' });
    out.write(Buffer.concat([MARK, salt, nonce]));
    await pipeline(createReadStream(source), cipher, out, { end: false });
    await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), () => resolve(undefined)).once('error', reject));
  };
}

/**
 * An unsealer that stretches the key once per salt: a backup's files share
 * theirs.
 *
 * @param {string} passphrase
 * @returns {(source: string, target: string) => Promise<void>} rejects, and
 *   leaves no target, when the file is not a sealed one, was changed, or the
 *   passphrase is not the one it was sealed with
 */
export function createUnsealer(passphrase) {
  /** @type {Map<string, Promise<Buffer>>} */
  const keys = new Map();
  return async function unseal(source, target) {
    const { size } = await stat(source);
    if (size < HEADER_BYTES + TAG_BYTES) throw new Error(source + ' is not a sealed file');
    const handle = await open(source, 'r');
    /** @type {Buffer} */
    let header;
    /** @type {Buffer} */
    let tag;
    try {
      header = (await handle.read(Buffer.alloc(HEADER_BYTES), 0, HEADER_BYTES, 0)).buffer;
      tag = (await handle.read(Buffer.alloc(TAG_BYTES), 0, TAG_BYTES, size - TAG_BYTES)).buffer;
    } finally {
      await handle.close();
    }
    if (!header.subarray(0, MARK.length).equals(MARK)) throw new Error(source + ' is not a sealed file');
    const salt = header.subarray(MARK.length, MARK.length + SALT_BYTES);
    const id = salt.toString('hex');
    let key = keys.get(id);
    if (key === undefined) {
      key = stretch(passphrase, salt);
      keys.set(id, key);
    }
    const decipher = createDecipheriv('aes-256-gcm', await key, header.subarray(MARK.length + SALT_BYTES));
    decipher.setAuthTag(tag);
    try {
      // An empty file has no bytes between the header and the tag.
      const body = size === HEADER_BYTES + TAG_BYTES ? [] : [createReadStream(source, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 })];
      if (body.length === 0) decipher.end();
      await pipeline(/** @type {any} */ ([...body, decipher, createWriteStream(target, { flags: 'wx' })]));
    } catch (error) {
      await rm(target, { force: true });
      const failed = error instanceof Error && /authenticate|auth/i.test(error.message);
      throw failed ? new Error(source + ' does not open with this key, or was changed since it was sealed') : error;
    }
  };
}
