// Text only the holder of a secret can read or change: AES-256-GCM, under a key derived from it.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const NONCE = 12;
const TAG = 16;

/** A key of its own for each purpose, so what is made for one is worth nothing for another. */
export const keyFor = (secret: string, purpose: string) =>
  Buffer.from(hkdfSync('sha256', secret, '', purpose, 32));

export const seal = (secret: string, purpose: string, text: string) => {
  const nonce = randomBytes(NONCE);
  const key = keyFor(secret, purpose);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG });
  const sealed = [nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()];
  return Buffer.concat(sealed).toString('base64url');
};

/** Throws when the value was not sealed under this secret for this purpose. */
export const unseal = (secret: string, purpose: string, value: string) => {
  const bytes = Buffer.from(value, 'base64url');
  const nonce = bytes.subarray(0, NONCE);
  const key = keyFor(secret, purpose);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG });
  decipher.setAuthTag(bytes.subarray(-TAG));
  return decipher.update(bytes.subarray(NONCE, -TAG), undefined, 'utf8') + decipher.final('utf8');
};
