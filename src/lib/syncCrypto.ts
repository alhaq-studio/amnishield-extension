/**
 * Cross-platform Zero-Knowledge E2EE engine matching Android `SyncCryptoEngine.kt`
 * and Web Portal `admin-console.js`.
 *
 * Wire Format:
 * - KEK: PBKDF2-HMAC-SHA256 (600,000 iterations, 16-byte random salt, 256-bit AES-GCM key)
 * - DEK: 32 random bytes (AES-256)
 * - Wrapped DEK (`public.vault.wrapped_dek`): "v1:<iv_b64>:<ct_b64>" with AAD "vault:<userId>"
 * - Sync Record (`public.sync_records.ciphertext`): "v1:<iv_b64>:<ct_b64>" with AAD "<userId>:<recordKey>"
 */

export const SYNC_CRYPTO_VERSION = "v1";
export const DEFAULT_KDF_ITERATIONS = 600_000;
export const MIN_KDF_ITERATIONS = 100_000;
export const MAX_KDF_ITERATIONS = 2_000_000;

const SALT_BYTES = 16;
const DEK_BYTES = 32;
const IV_BYTES = 12;

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function decodeBase64(encoded: string): Uint8Array {
  const clean = encoded.trim();
  if (!clean) throw new Error("Base64 input must not be empty");
  const normalized = clean.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateSalt(): Uint8Array {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  return salt;
}

export function generateDek(): Uint8Array {
  const dek = new Uint8Array(DEK_BYTES);
  crypto.getRandomValues(dek);
  return dek;
}

export function clampKdfIterations(iterations: number): number {
  if (!Number.isFinite(iterations) || iterations <= 0) return DEFAULT_KDF_ITERATIONS;
  return Math.min(MAX_KDF_ITERATIONS, Math.max(MIN_KDF_ITERATIONS, Math.floor(iterations)));
}

export function isEncryptedEnvelope(value: string | null | undefined): boolean {
  if (!value || typeof value !== "string") return false;
  const parts = value.trim().split(":");
  return parts.length === 3 && parts[0] === SYNC_CRYPTO_VERSION && parts[1]!.length > 0 && parts[2]!.length > 0;
}

export async function deriveKek(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_KDF_ITERATIONS,
): Promise<Uint8Array> {
  if (!passphrase) throw new Error("Sync passphrase must not be empty");
  if (salt.length < 8) throw new Error("KDF salt must be at least 8 bytes");
  const boundedIterations = clampKdfIterations(iterations);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: boundedIterations,
      hash: "SHA-256",
    },
    keyMaterial,
    DEK_BYTES * 8,
  );
  return new Uint8Array(bits);
}

async function encryptAesGcm(plaintext: Uint8Array, keyBytes: Uint8Array, aadText: string): Promise<string> {
  if (keyBytes.length !== DEK_BYTES) throw new Error("AES-256 key must be 32 bytes");
  const iv = new Uint8Array(IV_BYTES);
  crypto.getRandomValues(iv);
  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const aad = new TextEncoder().encode(aadText);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
    aesKey,
    plaintext as BufferSource,
  );
  return `${SYNC_CRYPTO_VERSION}:${encodeBase64(iv)}:${encodeBase64(new Uint8Array(ciphertext))}`;
}

async function decryptAesGcm(envelope: string, keyBytes: Uint8Array, aadText: string): Promise<Uint8Array> {
  if (keyBytes.length !== DEK_BYTES) throw new Error("AES-256 key must be 32 bytes");
  const parts = envelope.trim().split(":");
  if (parts.length !== 3 || parts[0] !== SYNC_CRYPTO_VERSION) {
    throw new Error("Unsupported ciphertext envelope format");
  }
  const iv = decodeBase64(parts[1]!);
  const ciphertext = decodeBase64(parts[2]!);
  if (iv.length !== IV_BYTES || ciphertext.length < 16) {
    throw new Error("Malformed AES-GCM envelope parameters");
  }
  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const aad = new TextEncoder().encode(aadText);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad, tagLength: 128 },
    aesKey,
    ciphertext as BufferSource,
  );
  return new Uint8Array(plaintext);
}

export async function wrapDek(dek: Uint8Array, kek: Uint8Array, userId: string): Promise<string> {
  if (dek.length !== DEK_BYTES) throw new Error("DEK must be 32 bytes");
  if (!userId.trim()) throw new Error("userId must not be blank");
  return encryptAesGcm(dek, kek, `vault:${userId.trim()}`);
}

export async function unwrapDek(wrappedDek: string, kek: Uint8Array, userId: string): Promise<Uint8Array> {
  if (!userId.trim()) throw new Error("userId must not be blank");
  const raw = await decryptAesGcm(wrappedDek, kek, `vault:${userId.trim()}`);
  if (raw.length !== DEK_BYTES) {
    throw new Error(`Unwrapped DEK has invalid length (${raw.length})`);
  }
  return raw;
}

export async function encryptRecord(
  plaintextJson: string,
  dek: Uint8Array,
  userId: string,
  recordKey: string,
): Promise<string> {
  if (!userId.trim() || !recordKey.trim()) throw new Error("AAD components must not be blank");
  const data = new TextEncoder().encode(plaintextJson);
  return encryptAesGcm(data, dek, `${userId.trim()}:${recordKey.trim()}`);
}

export async function decryptRecord(
  envelope: string,
  dek: Uint8Array,
  userId: string,
  recordKey: string,
): Promise<string> {
  if (!userId.trim() || !recordKey.trim()) throw new Error("AAD components must not be blank");
  const raw = await decryptAesGcm(envelope, dek, `${userId.trim()}:${recordKey.trim()}`);
  return new TextDecoder().decode(raw);
}
