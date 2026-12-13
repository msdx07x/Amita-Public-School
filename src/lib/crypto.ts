/**
 * Authenticated AES-256-GCM encryption & PBKDF2-HMAC-SHA256 key derivation.
 *
 * Binary Envelope (SFMB v1):
 *   [0..3]   Magic bytes: "SFMB" (0x53 0x46 0x4D 0x42)
 *   [4]      Format Version: 1
 *   [5..8]   PBKDF2 iterations (uint32 big-endian, default 100000)
 *   [9..24]  Random 16-byte salt
 *   [25..36] Random 12-byte GCM IV
 *   [37..N]  AES-256-GCM ciphertext || 16-byte GCM auth tag (AAD = header bytes [0..36])
 *
 * Uses native Web Crypto API (crypto.subtle) when available, and seamlessly falls back to
 * audited pure-JS @noble/ciphers + @noble/hashes so encryption works identically on
 * Windows 7/8/8.1/10/11 even over plain HTTP LAN or legacy browsers without SubtleCrypto.
 */

import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { getRandomBytes } from './compat';

export const BACKUP_MAGIC = new Uint8Array([0x53, 0x46, 0x4d, 0x42]); // "SFMB"
export const BACKUP_FORMAT_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 100_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const HEADER_LENGTH = 4 + 1 + 4 + SALT_LENGTH + IV_LENGTH; // 37 bytes
const GCM_TAG_LENGTH = 16;

export type CryptoEngine = 'auto' | 'webcrypto' | 'noble';

function hasWebCrypto(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    Boolean(
      globalThis.crypto &&
        globalThis.crypto.subtle &&
        typeof globalThis.crypto.subtle.importKey === 'function' &&
        typeof globalThis.crypto.subtle.deriveKey === 'function' &&
        typeof globalThis.crypto.subtle.encrypt === 'function' &&
        typeof globalThis.crypto.subtle.decrypt === 'function'
    )
  );
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256Hex(data: Uint8Array | string, engine: CryptoEngine = 'auto'): Promise<string> {
  const bytes = typeof data === 'string' ? encodeUtf8(data) : data;
  const useWeb = engine === 'webcrypto' || (engine === 'auto' && hasWebCrypto());

  let digest: Uint8Array;
  if (useWeb) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
    digest = new Uint8Array(buf);
  } else {
    digest = sha256(bytes);
  }

  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function hasValidEncryptedHeader(payload: Uint8Array): boolean {
  if (!payload || payload.byteLength < HEADER_LENGTH + GCM_TAG_LENGTH) {
    return false;
  }
  for (let i = 0; i < BACKUP_MAGIC.length; i++) {
    if (payload[i] !== BACKUP_MAGIC[i]) {
      return false;
    }
  }
  return payload[4] === BACKUP_FORMAT_VERSION;
}

export async function encryptBackupBytes(
  plaintext: Uint8Array,
  password: string,
  options?: { iterations?: number; engine?: CryptoEngine }
): Promise<Uint8Array> {
  const trimmed = password.trim();
  if (trimmed.length < 4) {
    throw new Error('Backup encryption password must be at least 4 characters long.');
  }

  const iterations = options?.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const engine = options?.engine ?? 'auto';
  const useWeb = engine === 'webcrypto' || (engine === 'auto' && hasWebCrypto());

  const salt = getRandomBytes(SALT_LENGTH);
  const iv = getRandomBytes(IV_LENGTH);

  const header = new Uint8Array(HEADER_LENGTH);
  header.set(BACKUP_MAGIC, 0);
  header[4] = BACKUP_FORMAT_VERSION;
  const view = new DataView(header.buffer);
  view.setUint32(5, iterations, false);
  header.set(salt, 9);
  header.set(iv, 25);

  const passwordBytes = encodeUtf8(trimmed);
  let encryptedPayload: Uint8Array;

  if (useWeb) {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      toArrayBuffer(passwordBytes),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const aesKey = await globalThis.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(salt),
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(header),
        tagLength: 128,
      },
      aesKey,
      toArrayBuffer(plaintext)
    );
    encryptedPayload = new Uint8Array(cipherBuf);
  } else {
    const derivedKey = pbkdf2(sha256, passwordBytes, salt, { c: iterations, dkLen: 32 });
    const cipher = gcm(derivedKey, iv, header);
    encryptedPayload = cipher.encrypt(plaintext);
  }

  const output = new Uint8Array(HEADER_LENGTH + encryptedPayload.byteLength);
  output.set(header, 0);
  output.set(encryptedPayload, HEADER_LENGTH);
  return output;
}

export async function decryptBackupBytes(
  encrypted: Uint8Array,
  password: string,
  options?: { engine?: CryptoEngine }
): Promise<Uint8Array> {
  if (!hasValidEncryptedHeader(encrypted)) {
    throw new Error('Invalid or unrecognized backup file format. Expected an encrypted .zip.enc backup.');
  }

  const trimmed = password.trim();
  if (!trimmed) {
    throw new Error('Please enter the backup encryption password.');
  }

  const header = encrypted.slice(0, HEADER_LENGTH);
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const iterations = view.getUint32(5, false);
  if (iterations < 10_000 || iterations > 2_000_000) {
    throw new Error('Backup header metadata is corrupted (invalid key derivation parameters).');
  }

  const salt = header.slice(9, 25);
  const iv = header.slice(25, 37);
  const ciphertext = encrypted.slice(HEADER_LENGTH);

  const engine = options?.engine ?? 'auto';
  const useWeb = engine === 'webcrypto' || (engine === 'auto' && hasWebCrypto());
  const passwordBytes = encodeUtf8(trimmed);

  try {
    if (useWeb) {
      const baseKey = await globalThis.crypto.subtle.importKey(
        'raw',
        toArrayBuffer(passwordBytes),
        'PBKDF2',
        false,
        ['deriveKey']
      );
      const aesKey = await globalThis.crypto.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: toArrayBuffer(salt),
          iterations,
          hash: 'SHA-256',
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(header),
          tagLength: 128,
        },
        aesKey,
        toArrayBuffer(ciphertext)
      );
      return new Uint8Array(plainBuf);
    } else {
      const derivedKey = pbkdf2(sha256, passwordBytes, salt, { c: iterations, dkLen: 32 });
      const cipher = gcm(derivedKey, iv, header);
      return cipher.decrypt(ciphertext);
    }
  } catch {
    throw new Error('Decryption failed. Either the backup password is incorrect or the backup file is corrupted.');
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

const COLLECTION_PIN_ITERATIONS = 50_000;

export async function hashCollectionPassword(
  password: string
): Promise<{ hash: string; salt: string }> {
  const trimmed = password.trim();
  if (trimmed.length < 4) {
    throw new Error('Fee collection password must be at least 4 characters long.');
  }
  const saltBytes = getRandomBytes(16);
  const derived = pbkdf2(sha256, encodeUtf8(trimmed), saltBytes, {
    c: COLLECTION_PIN_ITERATIONS,
    dkLen: 32,
  });
  return {
    hash: bytesToHex(derived),
    salt: bytesToHex(saltBytes),
  };
}

export async function verifyCollectionPassword(
  password: string,
  expectedHashHex: string,
  saltHex: string
): Promise<boolean> {
  const trimmed = password.trim();
  if (!trimmed || !expectedHashHex || !saltHex) return false;
  const saltBytes = hexToBytes(saltHex);
  const expectedBytes = hexToBytes(expectedHashHex);
  if (saltBytes.length !== 16 || expectedBytes.length !== 32) return false;

  const derived = pbkdf2(sha256, encodeUtf8(trimmed), saltBytes, {
    c: COLLECTION_PIN_ITERATIONS,
    dkLen: 32,
  });
  return constantTimeEqual(derived, expectedBytes);
}

