function toUrlB64(bytes: Uint8Array): string {
  const b64 = btoa(String.fromCharCode(...bytes));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Safe(str: string): Uint8Array {
  let normalized = str.trim().replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4 !== 0) {
    normalized += "=";
  }
  return Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0));
}

export async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomSalt(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return toUrlB64(arr);
}

export async function hashWithSalt(value: string, salt: string): Promise<string> {
  return sha256Hex(`${salt}|${value}`);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let res = 0;
  for (let i = 0; i < a.length; i++) {
    res |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return res === 0;
}

const PBKDF2_ITERATIONS = 600_000;
const MIN_VERIFY_ITERATIONS = 10_000;
const MAX_VERIFY_ITERATIONS = 1_000_000;

/**
 * Generates an OWASP-compliant PBKDF2-HMAC-SHA256 v3 password/Master PIN hash:
 * "v3$600000$<base64url-salt>$<base64url-hash>" (compatible with Android PasswordHasher).
 */
export async function hashPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return `v3$${PBKDF2_ITERATIONS}$${toUrlB64(saltBytes)}$${toUrlB64(new Uint8Array(derived))}`;
}

export async function verifyPassword(input: string, stored?: string): Promise<boolean> {
  if (!stored || typeof stored !== "string") return false;
  // Reject plaintext / unhashed values to prevent authentication downgrade
  if (!stored.startsWith("v2$") && !stored.startsWith("v3$")) {
    return false;
  }

  // Handle v3 PBKDF2 hash (standard cross-platform Android / Extension / Console format)
  if (stored.startsWith("v3$")) {
    const parts = stored.substring(3).split("$");
    if (parts.length !== 3) return false;
    const rawIterations = Number(parts[0]);
    if (!Number.isFinite(rawIterations) || rawIterations <= 0) return false;
    const iterations = Math.min(MAX_VERIFY_ITERATIONS, Math.max(MIN_VERIFY_ITERATIONS, Math.floor(rawIterations)));
    const saltB64 = parts[1];
    const expectedB64 = parts[2];
    if (!saltB64 || !expectedB64) return false;
    try {
      const salt = fromB64Safe(saltB64);
      const expectedBytes = fromB64Safe(expectedB64);
      if (salt.length === 0 || expectedBytes.length === 0) return false;
      const enc = new TextEncoder();
      const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(input),
        { name: "PBKDF2" },
        false,
        ["deriveBits"],
      );
      const derived = await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: salt as BufferSource,
          iterations,
          hash: "SHA-256",
        },
        keyMaterial,
        expectedBytes.length * 8,
      );
      const derivedBytes = new Uint8Array(derived);
      const standardB64 = btoa(String.fromCharCode(...derivedBytes));
      const urlB64 = toUrlB64(derivedBytes);
      return timingSafeEqual(expectedB64, standardB64) || timingSafeEqual(expectedB64, urlB64);
    } catch {
      return false;
    }
  }

  // Handle legacy v2 salted SHA-256 (supports both Extension hex `${salt}|${input}` and Android Base64 `sha256(saltBytes + inputBytes)`)
  const parts = stored.substring(3).split("$");
  if (parts.length !== 2) return false;
  const salt = parts[0]!;
  const expected = parts[1]!;

  if (/^[0-9a-f]{64}$/i.test(expected)) {
    const actualHex = await hashWithSalt(input, salt);
    return timingSafeEqual(expected.toLowerCase(), actualHex.toLowerCase());
  }

  try {
    const saltBytes = fromB64Safe(salt);
    const inputBytes = new TextEncoder().encode(input);
    const combined = new Uint8Array(saltBytes.length + inputBytes.length);
    combined.set(saltBytes, 0);
    combined.set(inputBytes, saltBytes.length);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", combined));
    const standardB64 = btoa(String.fromCharCode(...digest));
    const urlB64 = toUrlB64(digest);
    return timingSafeEqual(expected, standardB64) || timingSafeEqual(expected, urlB64);
  } catch {
    const actualFallback = await hashWithSalt(input, salt);
    return timingSafeEqual(expected, actualFallback);
  }
}

export async function hashSecurityAnswer(answer: string): Promise<string> {
  const salt = randomSalt(16);
  const cleanAnswer = answer.trim().toLowerCase();
  const hash = await hashWithSalt(cleanAnswer, salt);
  return `v2$${salt}$${hash}`;
}

export async function verifySecurityAnswer(input: string, stored?: string): Promise<boolean> {
  if (!stored) return false;
  const cleanInput = input.trim().toLowerCase();
  if (!stored.startsWith("v2$")) {
    return stored.trim().toLowerCase() === cleanInput;
  }
  const parts = stored.substring(3).split("$");
  if (parts.length !== 2) return false;
  const salt = parts[0];
  const expected = parts[1];
  const actual = await hashWithSalt(cleanInput, salt!);
  return timingSafeEqual(expected, actual);
}
