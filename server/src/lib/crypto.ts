import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const keyFile = path.join(dataDir, "secret.key");

function loadOrCreateKey(): Buffer {
  if (process.env.ENCRYPTION_KEY) {
    const fromEnv = Buffer.from(process.env.ENCRYPTION_KEY, "base64");
    if (fromEnv.length === 32) return fromEnv;
    console.warn("ENCRYPTION_KEY is set but is not 32 bytes of base64 — ignoring it and using the on-disk key file instead.");
  }
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(keyFile)) {
    return fs.readFileSync(keyFile);
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, key, { mode: 0o600 });
  return key;
}

const KEY = loadOrCreateKey();
const PREFIX = "chv1:"; // marks a value as already encrypted, so plaintext values from older DBs/tests degrade gracefully

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, authTag, ciphertext]).toString("base64");
}

export function decryptSecret(value: string | null): string | null {
  if (!value) return value;
  if (!value.startsWith(PREFIX)) return value; // not encrypted (legacy row, or a non-secret field)
  const raw = Buffer.from(value.slice(PREFIX.length), "base64");
  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
