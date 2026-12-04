import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import {
  automationEventTypeValidator,
  automationStatusValidator,
} from "./schema";
import { requireAdminUser } from "./lib/auth";
import { RETRY_BACKOFF_MS, VALIDATION_LIMITS } from "./lib/constants";
import { signPayload } from "./lib/hmac";
import { enforceRateLimit } from "./lib/rateLimit";
import {
  daysBetweenIsoDates,
  firstNameOnly,
  maskEmail,
  sanitizeErrorMessage,
  todayIsoDate,
} from "./lib/validation";

const EVENT_SENT_SUMMARIES: Record<string, string> = {
  "loan.requested": "Request notification sent via n8n",
  "loan.approved": "Approval notification sent via n8n",
  "loan.declined": "Decline notification sent via n8n",
  "loan.returned": "Return confirmation sent via n8n",
};

/**
 * Outbound HMAC-signed webhook dispatcher to n8n with exponential backoff retries.
 * Sends ONLY the minimal fields required for notification delivery (data minimization).
 */
export const dispatchRequestNotification = internalAction({
  args: {
    eventId: v.id("automationEvents"),
    idempotencyKey: v.string(),
    eventType: v.union(
      v.literal("loan.requested"),
      v.literal("loan.approved"),
      v.literal("loan.declined"),
      v.literal("loan.returned")
    ),
    loanId: v.id("loans"),
    toolName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    recipientFirstName: v.string(),
    recipientMaskedEmail: v.optional(v.string()),
    counterpartyFirstName: v.string(),
    occurredAt: v.number(),
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL?.trim();
    const signingSecret = process.env.N8N_WEBHOOK_SIGNING_SECRET?.trim();

    if (!webhookUrl) {
      await ctx.runMutation(internal.n8n.markEventDispatchResult, {
        eventId: args.eventId,
        status: "failed",
        attempts: args.attempt,
        summary: "Webhook not dispatched (N8N_REQUEST_WEBHOOK_URL unset)",
        errorMessage:
          "N8N_REQUEST_WEBHOOK_URL environment variable is not configured on Convex.",
      });
      return { delivered: false, reason: "missing_webhook_url" };
    }

    if (!signingSecret || signingSecret.length < 16) {
      await ctx.runMutation(internal.n8n.markEventDispatchResult, {
        eventId: args.eventId,
        status: "failed",
        attempts: args.attempt,
        summary: "Webhook blocked (signing secret missing)",
        errorMessage:
          "N8N_WEBHOOK_SIGNING_SECRET must be set to at least 16 characters.",
      });
      return { delivered: false, reason: "missing_signing_secret" };
    }

    // Strict data-minimized payload: only fields needed to compose a user notification
    const payload = {
      eventId: args.idempotencyKey,
      eventType: args.eventType,
      occurredAt: new Date(args.occurredAt).toISOString(),
      loanId: String(args.loanId),
      toolName: args.toolName,
      startDate: args.startDate,
      endDate: args.endDate,
      recipient: {
        displayName: args.recipientFirstName,
        maskedContact: args.recipientMaskedEmail ?? null,
      },
      counterpartyFirstName: args.counterpartyFirstName,
    };

    const rawBody = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await signPayload(signingSecret, timestamp, rawBody);

    let shouldRetry = false;
    let errorMessage: string | undefined;

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Timestamp": timestamp,
          "X-LendLoop-Signature": signature,
          "X-LendLoop-Idempotency-Key": args.idempotencyKey,
          "X-LendLoop-Event": args.eventType,
        },
        body: rawBody,
        signal: AbortSignal.timeout(10_000),
      });

      if (response.ok) {
        await ctx.runMutation(internal.n8n.markEventDispatchResult, {
          eventId: args.eventId,
          status: "sent",
          attempts: args.attempt,
          summary:
            EVENT_SENT_SUMMARIES[args.eventType] ?? "Notification sent via n8n",
        });
        return { delivered: true };
      }

      // Retry transient server errors and rate limits; do not retry 401/400 config errors
      shouldRetry = response.status >= 500 || response.status === 429;
      errorMessage = `n8n webhook responded with HTTP ${response.status}`;
    } catch (err) {
      shouldRetry = true;
      errorMessage = sanitizeErrorMessage(err);
    }

    if (shouldRetry && args.attempt < VALIDATION_LIMITS.maxWebhookAttempts) {
      const backoffMs =
        RETRY_BACKOFF_MS[args.attempt - 1] ?? RETRY_BACKOFF_MS[2];

      await ctx.runMutation(internal.n8n.markEventDispatchResult, {
        eventId: args.eventId,
        status: "pending",
        attempts: args.attempt,
        summary: `Webhook retry ${args.attempt}/${VALIDATION_LIMITS.maxWebhookAttempts} scheduled`,
        errorMessage,
      });

      await ctx.scheduler.runAfter(
        backoffMs,
        internal.n8n.dispatchRequestNotification,
        {
          ...args,
          attempt: args.attempt + 1,
        }
      );

      return { delivered: false, retrying: true };
    }

    await ctx.runMutation(internal.n8n.markEventDispatchResult, {
      eventId: args.eventId,
      status: "failed",
      attempts: args.attempt,
      summary: "Notification delivery failed (visible in admin log)",
      errorMessage: errorMessage ?? "Webhook delivery failed after retries",
    });

    return { delivered: false, retrying: false };
  },
});

export const markEventDispatchResult = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    status: automationStatusValidator,
    attempts: v.number(),
    summary: v.string(),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.eventId, {
      status: args.status,
      attempts: args.attempts,
      summary: args.summary,
      errorMessage: args.errorMessage,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Internal query invoked ONLY by the HMAC-authenticated GET /api/n8n/overdue-loans endpoint.
 * Returns only currently overdue loans that have not already received a reminder today,
 * projected strictly to the minimal fields required for reminder dispatch.
 */
export const getOverdueLoansForN8n = internalQuery({
  args: {
    asOfDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const today = args.asOfDate ?? todayIsoDate();

    const overdueApproved = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) =>
        q.eq("status", "approved").lt("endDate", today)
      )
      .collect();

    const dueForReminder = overdueApproved.filter(
      (loan) => loan.lastReminderDate !== today
    );

    const results = await Promise.all(
      dueForReminder.map(async (loan) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);

        const daysOverdue = Math.max(1, daysBetweenIsoDates(loan.endDate, today));

        return {
          loanId: String(loan._id),
          toolName: tool?.name ?? "Borrowed tool",
          endDate: loan.endDate,
          daysOverdue,
          borrowerDisplayName: borrower
            ? firstNameOnly(borrower.displayName)
            : "Neighbor",
          borrowerMaskedContact: maskEmail(borrower?.contactEmail) ?? null,
          reminderKey: `overdue:${loan._id}:${today}`,
        };
      })
    );

    return {
      asOfDate: today,
      count: results.length,
      loans: results,
    };
  },
});

/**
 * Idempotent write-back invoked ONLY by HMAC-verified POST /api/n8n/reminder-status.
 * Retries with the same `idempotencyKey` return `{ duplicate: true }` without
 * duplicating records or double-incrementing `reminderCount`.
 */
export const recordReminderStatus = internalMutation({
  args: {
    loanId: v.string(),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("delivered"), v.literal("failed")),
    channel: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    n8nExecutionId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return {
        ok: true,
        duplicate: true,
        eventId: String(existing._id),
      };
    }

    const normalizedLoanId = ctx.db.normalizeId("loans", args.loanId);
    if (!normalizedLoanId) {
      return {
        ok: false,
        duplicate: false,
        error: "Invalid loanId",
      };
    }

    const loan = await ctx.db.get(normalizedLoanId);
    if (!loan) {
      return {
        ok: false,
        duplicate: false,
        error: "Loan not found",
      };
    }

    const now = args.sentAt ?? Date.now();
    const today = todayIsoDate(now);
    const safeChannel = (args.channel ?? "n8n_reminder").slice(0, 40);
    const safeSummary =
      args.status === "failed"
        ? "Overdue reminder failed in n8n"
        : `Overdue reminder sent (${safeChannel})`;

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId: loan._id,
      eventType: "loan.overdue_reminder",
      direction: "inbound_from_n8n",
      status: args.status,
      channel: safeChannel,
      summary: safeSummary,
      attempts: 1,
      n8nExecutionId: args.n8nExecutionId?.slice(0, 80),
      errorMessage: args.errorMessage
        ? sanitizeErrorMessage(args.errorMessage)
        : undefined,
      createdAt: now,
      updatedAt: now,
    });

    if (args.status === "sent" || args.status === "delivered") {
      await ctx.db.patch(loan._id, {
        lastReminderSentAt: now,
        lastReminderDate: today,
        reminderCount: loan.reminderCount + 1,
        updatedAt: now,
      });
    }

    return {
      ok: true,
      duplicate: false,
      eventId: String(eventId),
    };
  },
});

/**
 * Idempotent delivery acknowledgement from n8n Workflow 1 back to Convex.
 */
export const recordDeliveryAck = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.optional(v.string()),
    channel: v.optional(v.string()),
    n8nExecutionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    const now = Date.now();
    const safeChannel = (args.channel ?? "n8n_mock_log").slice(0, 40);

    if (existing) {
      if (existing.status === "delivered") {
        return { ok: true, duplicate: true, eventId: String(existing._id) };
      }
      await ctx.db.patch(existing._id, {
        status: "delivered",
        channel: safeChannel,
        n8nExecutionId: args.n8nExecutionId?.slice(0, 80),
        summary: `${existing.summary.replace("queued", "delivered")} (${safeChannel})`,
        updatedAt: now,
      });
      return { ok: true, duplicate: false, eventId: String(existing._id) };
    }

    const normalizedLoanId = args.loanId
      ? ctx.db.normalizeId("loans", args.loanId)
      : null;

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId: normalizedLoanId ?? undefined,
      eventType: "loan.requested",
      direction: "inbound_from_n8n",
      status: "delivered",
      channel: safeChannel,
      summary: `Notification delivered (${safeChannel})`,
      attempts: 1,
      n8nExecutionId: args.n8nExecutionId?.slice(0, 80),
      createdAt: now,
      updatedAt: now,
    });

    return { ok: true, duplicate: false, eventId: String(eventId) };
  },
});

/**
 * Idempotent error intake invoked by n8n's centralized Error Workflow (`03-error-handler.json`)
 * so failed workflow runs are surfaced directly inside LendLoop's Admin view.
 */
export const recordWorkflowError = internalMutation({
  args: {
    idempotencyKey: v.string(),
    workflowName: v.string(),
    failedNode: v.optional(v.string()),
    n8nExecutionId: v.optional(v.string()),
    errorMessage: v.string(),
    loanId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { ok: true, duplicate: true, eventId: String(existing._id) };
    }

    const normalizedLoanId = args.loanId
      ? ctx.db.normalizeId("loans", args.loanId)
      : null;

    const now = Date.now();
    const safeWorkflow = args.workflowName.slice(0, 80);
    const safeNode = args.failedNode ? ` (${args.failedNode.slice(0, 60)})` : "";

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId: normalizedLoanId ?? undefined,
      eventType: "workflow.error",
      direction: "inbound_from_n8n",
      status: "failed",
      channel: "n8n_error_workflow",
      summary: `Workflow error in ${safeWorkflow}${safeNode}`,
      attempts: 1,
      n8nExecutionId: args.n8nExecutionId?.slice(0, 80),
      errorMessage: sanitizeErrorMessage(args.errorMessage),
      createdAt: now,
      updatedAt: now,
    });

    return { ok: true, duplicate: false, eventId: String(eventId) };
  },
});

/**
 * Internal helper used by Convex HTTP actions to enforce per-route rate limits.
 */
export const checkHttpRateLimit = internalMutation({
  args: {
    bucketKey: v.string(),
    maxRequests: v.number(),
    windowMs: v.number(),
  },
  handler: async (ctx, args) => {
    return enforceRateLimit(ctx, args);
  },
});

/**
 * Admin-only query: surfaces recent automation activity & errors so failures never go unseen.
 */
export const listRecentAutomationEvents = query({
  args: {
    eventType: v.optional(automationEventTypeValidator),
  },
  handler: async (ctx, args) => {
    await requireAdminUser(ctx);

    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_created_at")
      .order("desc")
      .take(50);

    const filtered = args.eventType
      ? events.filter((e) => e.eventType === args.eventType)
      : events;

    return {
      summary: {
        total: events.length,
        deliveredOrSent: events.filter(
          (e) => e.status === "sent" || e.status === "delivered"
        ).length,
        failed: events.filter((e) => e.status === "failed").length,
        pending: events.filter((e) => e.status === "pending").length,
      },
      events: filtered.map((e) => ({
        _id: e._id,
        idempotencyKey: e.idempotencyKey,
        loanId: e.loanId,
        eventType: e.eventType,
        direction: e.direction,
        status: e.status,
        channel: e.channel,
        summary: e.summary,
        attempts: e.attempts,
        n8nExecutionId: e.n8nExecutionId,
        errorMessage: e.errorMessage,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
    };
  },
});
