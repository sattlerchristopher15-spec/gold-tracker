// End-to-end encryption for device sync (WebCrypto only).
// The passphrase never leaves the device. PBKDF2 turns it into 512 bits:
// the first half is the AES-256-GCM key (non-extractable), the second half the server access token.
// The server stores only a hash of the token and never sees the AES key or the plaintext.
const te = new TextEncoder(), td = new TextDecoder();
export const PBKDF2_ITERATIONS = 600000;

export function toB64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const newVaultId = () => toB64u(random(16)); // 128 bit, 22 characters
export const newSalt = () => toB64u(random(16));

export async function deriveKeys(passphrase, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', te.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64u(salt), iterations }, base, 512));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const token = toB64u(bits.slice(32));
  bits.fill(0);
  return { key, token };
}

/** aad binds the ciphertext to one vault, so blocks cannot be swapped between vaults. */
export async function encryptJson(key, data, aad) {
  const iv = random(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, te.encode(JSON.stringify(data)));
  return { iv: toB64u(iv), ct: toB64u(new Uint8Array(ct)) };
}

export async function decryptJson(key, { iv, ct }, aad) {
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64u(iv), additionalData: te.encode(aad) }, key, fromB64u(ct));
  } catch {
    throw new Error('Entschlüsselung fehlgeschlagen: falsches Passwort oder beschädigte Daten.');
  }
  return JSON.parse(td.decode(plain));
}
