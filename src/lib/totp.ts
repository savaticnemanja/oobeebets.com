import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time passwords (RFC 6238) — what Google Authenticator,
 * 1Password, Authy and the rest show — and the recovery codes beside them.
 *
 * The standard parameters every app assumes: HMAC-SHA1, a 30-second step, six
 * digits. Kept free of `server-only` and of the database, so the test scripts
 * can make real codes with the same functions the server checks them with.
 */

export const STEP_SECONDS = 30;
const DIGITS = 6;
/** One step either side: a phone's clock a little off, or a code typed as it rolled over. */
const WINDOW = 1;

/* ----------------------------------------------------------------- base32 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i === -1) throw new Error("Not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/* ------------------------------------------------------------------- TOTP */

/** 160 random bits — the size RFC 4226 recommends for SHA-1. */
export function generateSecret(): string {
  return base32Encode(randomBytes(20));
}

export function stepAt(ms: number = Date.now()): number {
  return Math.floor(ms / 1000 / STEP_SECONDS);
}

/** The code for one 30-second step. */
export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(n).padStart(DIGITS, "0");
}

/** Just the digits of what was typed: "123 456" and "123-456" are both 123456. */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, "");
}

export function looksLikeTotp(input: string): boolean {
  return /^\d{6}$/.test(normalizeCode(input));
}

/**
 * The step a code is valid for, within a step either side of now, or null.
 * The caller refuses a step at or before the last one accepted, so a code
 * can't be replayed inside its window.
 */
export function matchStep(secret: string, input: string, now: number = Date.now()): number | null {
  const code = normalizeCode(input);
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepAt(now);
  // Every candidate is checked, match or not, so timing says nothing about which one matched.
  let found: number | null = null;
  for (let s = current - WINDOW; s <= current + WINDOW; s++) {
    if (timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) found ??= s;
  }
  return found;
}

/** What an authenticator app scans: otpauth://totp/oobee%20bets:me@x?secret=…&issuer=oobee%20bets */
export function otpauthUri(secret: string, account: string, issuer: string): string {
  // %20, not URLSearchParams' "+": some apps show a "+" in the issuer literally.
  const e = encodeURIComponent;
  const q = `secret=${secret}&issuer=${e(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
  return `otpauth://totp/${e(issuer)}:${e(account)}?${q}`;
}

/* --------------------------------------------------------- recovery codes */

export const RECOVERY_CODE_COUNT = 10;
/** No 0/o, 1/l/i: these get read off paper and typed back. */
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** "k7mq2-x9pwd": ten characters, about 50 bits each. */
export function generateRecoveryCodes(n: number = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: n }, () => {
    const chars = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

/** Case, spaces and dashes don't matter when one is typed back. */
export function normalizeRecoveryCode(input: string): string {
  return input.toLowerCase().replace(/[\s-]/g, "");
}

export function hashRecoveryCode(input: string): string {
  return createHash("sha256").update(normalizeRecoveryCode(input)).digest("hex");
}
