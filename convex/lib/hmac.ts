import { VALIDATION_LIMITS } from "./constants";

const SIGNATURE_PREFIX = "sha256=";
const HEX_64_RE = /^[0-9a-f]{64}$/;

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  const normalized = hex.toLowerCase();
  if (!HEX_64_RE.test(normalized)) {
    return null;
  }
  const buffer = new ArrayBuffer(32);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < 32; i += 1) {
    out[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function importHmacKey(
  secret: string,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  if (!secret || secret.length < 16) {
    throw new Error("Webhook signing secret is not configured securely.");
  }
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: { name: "SHA-256" } },
    false,
    usages
  );
}

export function buildPayloadSigningInput(
  timestampSeconds: string,
  rawBody: string
): string {
  return `${timestampSeconds}.${rawBody}`;
}

export function buildGetSigningInput(
  pathname: string,
  timestampSeconds: string
): string {
  return `GET\n${pathname}\n${timestampSeconds}\n`;
}

export async function signPayload(
  secret: string,
  timestampSeconds: string,
  rawBody: string
): Promise<string> {
  const key = await importHmacKey(secret, ["sign"]);
  const message = buildPayloadSigningInput(timestampSeconds, rawBody);
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return `${SIGNATURE_PREFIX}${bytesToHex(mac)}`;
}

export async function signGetRequest(
  secret: string,
  pathname: string,
  timestampSeconds: string
): Promise<string> {
  const key = await importHmacKey(secret, ["sign"]);
  const message = buildGetSigningInput(pathname, timestampSeconds);
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return `${SIGNATURE_PREFIX}${bytesToHex(mac)}`;
}

export interface SignatureVerificationResult {
  valid: boolean;
  reason?: string;
}

function validateTimestamp(
  timestampHeader: string | null,
  nowMs: number,
  maxSkewSeconds: number
): { ok: true; timestamp: string } | { ok: false; reason: string } {
  if (!timestampHeader || !/^\d{9,12}$/.test(timestampHeader.trim())) {
    return { ok: false, reason: "Missing or malformed timestamp header" };
  }
  const tsSeconds = Number(timestampHeader.trim());
  const nowSeconds = Math.floor(nowMs / 1000);
  const drift = Math.abs(nowSeconds - tsSeconds);
  if (drift > maxSkewSeconds) {
    return { ok: false, reason: "Timestamp outside allowed replay window" };
  }
  return { ok: true, timestamp: timestampHeader.trim() };
}

async function verifySignatureAgainstInput(
  secret: string,
  signatureHeader: string | null,
  signingInput: string
): Promise<SignatureVerificationResult> {
  if (!signatureHeader || !signatureHeader.startsWith(SIGNATURE_PREFIX)) {
    return { valid: false, reason: "Missing or malformed signature header" };
  }

  const providedHex = signatureHeader.slice(SIGNATURE_PREFIX.length);
  const providedBytes = hexToBytes(providedHex);
  if (!providedBytes) {
    return { valid: false, reason: "Invalid signature encoding" };
  }

  const key = await importHmacKey(secret, ["verify"]);
  // crypto.subtle.verify performs a constant-time MAC check
  const verified = await crypto.subtle.verify(
    "HMAC",
    key,
    providedBytes,
    new TextEncoder().encode(signingInput)
  );

  return verified
    ? { valid: true }
    : { valid: false, reason: "Signature mismatch" };
}

export async function verifyWebhookPayloadSignature(params: {
  secret: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): Promise<SignatureVerificationResult> {
  const nowMs = params.nowMs ?? Date.now();
  const maxSkewSeconds =
    params.maxSkewSeconds ?? VALIDATION_LIMITS.webhookMaxSkewSeconds;

  const tsCheck = validateTimestamp(
    params.timestampHeader,
    nowMs,
    maxSkewSeconds
  );
  if (!tsCheck.ok) {
    return { valid: false, reason: tsCheck.reason };
  }

  return verifySignatureAgainstInput(
    params.secret,
    params.signatureHeader,
    buildPayloadSigningInput(tsCheck.timestamp, params.rawBody)
  );
}

export async function verifySignedGetRequest(params: {
  secret: string;
  pathname: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  nowMs?: number;
  maxSkewSeconds?: number;
}): Promise<SignatureVerificationResult> {
  const nowMs = params.nowMs ?? Date.now();
  const maxSkewSeconds =
    params.maxSkewSeconds ?? VALIDATION_LIMITS.webhookMaxSkewSeconds;

  const tsCheck = validateTimestamp(
    params.timestampHeader,
    nowMs,
    maxSkewSeconds
  );
  if (!tsCheck.ok) {
    return { valid: false, reason: tsCheck.reason };
  }

  return verifySignatureAgainstInput(
    params.secret,
    params.signatureHeader,
    buildGetSigningInput(params.pathname, tsCheck.timestamp)
  );
}
