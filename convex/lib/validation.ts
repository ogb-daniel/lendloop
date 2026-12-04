import { ConvexError } from "convex/values";
import { VALIDATION_LIMITS } from "./constants";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Strip non-printable ASCII control characters (except standard newlines/tabs normalized to spaces)
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeText(value: string): string {
  return value.replace(CONTROL_CHARS_RE, "").trim();
}

export function validateToolInput(input: {
  name: string;
  description: string;
}): { name: string; description: string } {
  const name = sanitizeText(input.name);
  const description = sanitizeText(input.description);

  if (
    name.length < VALIDATION_LIMITS.toolNameMin ||
    name.length > VALIDATION_LIMITS.toolNameMax
  ) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: `Tool name must be between ${VALIDATION_LIMITS.toolNameMin} and ${VALIDATION_LIMITS.toolNameMax} characters.`,
    });
  }

  if (
    description.length < VALIDATION_LIMITS.toolDescriptionMin ||
    description.length > VALIDATION_LIMITS.toolDescriptionMax
  ) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: `Description must be between ${VALIDATION_LIMITS.toolDescriptionMin} and ${VALIDATION_LIMITS.toolDescriptionMax} characters.`,
    });
  }

  return { name, description };
}

export function validateOptionalNote(note: string | undefined): string | undefined {
  if (note === undefined) return undefined;
  const cleaned = sanitizeText(note);
  if (cleaned.length === 0) return undefined;
  if (cleaned.length > VALIDATION_LIMITS.noteMax) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: `Note cannot exceed ${VALIDATION_LIMITS.noteMax} characters.`,
    });
  }
  return cleaned;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function todayIsoDate(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function daysBetweenIsoDates(startIso: string, endIso: string): number {
  const startMs = Date.parse(`${startIso}T00:00:00Z`);
  const endMs = Date.parse(`${endIso}T00:00:00Z`);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function validateLoanDateRange(
  startDate: string,
  endDate: string,
  nowMs: number = Date.now()
): { startDate: string; endDate: string } {
  const cleanStart = startDate.trim();
  const cleanEnd = endDate.trim();

  if (!isValidIsoDate(cleanStart) || !isValidIsoDate(cleanEnd)) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Dates must use valid YYYY-MM-DD format.",
    });
  }

  const today = todayIsoDate(nowMs);
  if (cleanStart < today) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Start date cannot be in the past.",
    });
  }

  if (cleanEnd < cleanStart) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "End date must be on or after the start date.",
    });
  }

  const spanDays = daysBetweenIsoDates(cleanStart, cleanEnd) + 1;
  if (spanDays > VALIDATION_LIMITS.maxLoanDays) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: `Borrow duration cannot exceed ${VALIDATION_LIMITS.maxLoanDays} days.`,
    });
  }

  return { startDate: cleanStart, endDate: cleanEnd };
}

export function datesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function maskEmail(email: string | undefined): string | undefined {
  if (!email) return undefined;
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0 || atIdx === trimmed.length - 1) return undefined;
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.slice(0, 1);
  return `${visible}***@${domain}`;
}

export function firstNameOnly(displayName: string): string {
  const cleaned = sanitizeText(displayName);
  if (!cleaned) return "Neighbor";
  const first = cleaned.split(/\s+/)[0];
  return first ? first.slice(0, 40) : "Neighbor";
}

export function sanitizeErrorMessage(raw: unknown): string {
  const str =
    raw instanceof Error
      ? raw.message
      : typeof raw === "string"
        ? raw
        : "Unexpected automation error";
  // Strip any bearer tokens, hex secrets >= 32 chars, or email addresses before logging
  return str
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/sha256=[a-f0-9]{16,}/gi, "sha256=[REDACTED]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/\b[a-f0-9]{32,}\b/gi, "[REDACTED_HEX]")
    .slice(0, 240);
}
