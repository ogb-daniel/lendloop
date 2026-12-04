export const TOOL_CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  power_tools: "Power Tools",
  hand_tools: "Hand Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const TOOL_CONDITIONS = ["like_new", "good", "fair"] as const;

export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const TOOL_CONDITION_LABELS: Record<ToolCondition, string> = {
  like_new: "Like New",
  good: "Good",
  fair: "Fair",
};

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "returned",
  "cancelled",
] as const;

export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const VALIDATION_LIMITS = {
  toolNameMin: 2,
  toolNameMax: 80,
  toolDescriptionMin: 8,
  toolDescriptionMax: 600,
  noteMax: 300,
  displayNameMax: 80,
  maxLoanDays: 60,
  webhookMaxSkewSeconds: 300,
  maxWebhookAttempts: 3,
} as const;

export const RETRY_BACKOFF_MS = [5_000, 30_000, 120_000] as const;
