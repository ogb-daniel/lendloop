import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const toolCategoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("hand_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("other")
);

export const toolConditionValidator = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("fair")
);

export const toolAvailabilityValidator = v.union(
  v.literal("available"),
  v.literal("on_loan")
);

export const userRoleValidator = v.union(v.literal("user"), v.literal("admin"));

export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled")
);

export const automationEventTypeValidator = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.returned"),
  v.literal("loan.overdue_reminder"),
  v.literal("workflow.error")
);

export const automationStatusValidator = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("failed")
);

export default defineSchema({
  users: defineTable({
    clerkUserId: v.string(),
    displayName: v.string(),
    // Stored privately for server-side notifications only; never exposed raw to other users.
    contactEmail: v.optional(v.string()),
    role: userRoleValidator,
    isTrustedLender: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
    availabilityStatus: toolAvailabilityValidator,
    isDeleted: v.boolean(),
    deletedAt: v.optional(v.number()),
    deletedBy: v.optional(v.id("users")),
    deletionReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_deleted_availability", ["isDeleted", "availabilityStatus"])
    .index("by_deleted_category", ["isDeleted", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD (UTC calendar date)
    endDate: v.string(), // YYYY-MM-DD (UTC calendar date)
    status: loanStatusValidator,
    borrowerNote: v.optional(v.string()),
    decisionNote: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    lastReminderSentAt: v.optional(v.number()),
    lastReminderDate: v.optional(v.string()), // YYYY-MM-DD for daily idempotency
    reminderCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_lender", ["lenderId", "createdAt"])
    .index("by_borrower", ["borrowerId", "createdAt"])
    .index("by_status_end_date", ["status", "endDate"]),

  automationEvents: defineTable({
    idempotencyKey: v.string(),
    loanId: v.optional(v.id("loans")),
    eventType: automationEventTypeValidator,
    direction: v.union(
      v.literal("outbound_to_n8n"),
      v.literal("inbound_from_n8n")
    ),
    status: automationStatusValidator,
    channel: v.optional(v.string()),
    summary: v.string(),
    attempts: v.number(),
    n8nExecutionId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_loan", ["loanId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  auditLogs: defineTable({
    actorUserId: v.id("users"),
    action: v.string(),
    targetType: v.union(
      v.literal("tool"),
      v.literal("user"),
      v.literal("loan")
    ),
    targetId: v.string(),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_created_at", ["createdAt"]),

  rateLimits: defineTable({
    bucketKey: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_bucket", ["bucketKey"]),
});
