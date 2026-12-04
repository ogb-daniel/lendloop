import {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
} from "@convex/lib/constants";

export {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
};

export function formatRelativeTime(timestampMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "1 day ago";
  if (diffDay < 30) return `${diffDay} days ago`;
  const date = new Date(timestampMs);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatIsoDateShort(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const date = new Date(
    Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  );
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateRange(startDate: string, endDate: string): string {
  if (startDate === endDate) {
    return formatIsoDateShort(startDate);
  }
  return `${formatIsoDateShort(startDate)} to ${formatIsoDateShort(endDate)}`;
}

export function todayLocalIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(baseIso: string, days: number): string {
  const ms = Date.parse(`${baseIso}T00:00:00Z`);
  if (Number.isNaN(ms)) return baseIso;
  const next = new Date(ms + days * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function extractFriendlyError(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const maybeData = (err as { data?: unknown }).data;
    if (
      typeof maybeData === "object" &&
      maybeData !== null &&
      typeof (maybeData as { message?: unknown }).message === "string"
    ) {
      return (maybeData as { message: string }).message;
    }
    if (
      "message" in err &&
      typeof (err as { message?: unknown }).message === "string"
    ) {
      const msg = (err as { message: string }).message;
      // Strip Convex stack noise if present
      const cleanLine = msg.split("\n")[0]?.replace(/^\[CONVEX[^\]]*\]\s*/i, "");
      if (cleanLine && cleanLine.length < 180) {
        return cleanLine;
      }
    }
  }
  return "Something went wrong while completing that action. Please try again.";
}
