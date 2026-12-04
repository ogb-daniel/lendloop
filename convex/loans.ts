import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import {
  assertOwnerOnly,
  requireAdminUser,
  requireAuthenticatedUser,
  requireOrProvisionUser,
} from "./lib/auth";
import {
  datesOverlap,
  daysBetweenIsoDates,
  firstNameOnly,
  maskEmail,
  todayIsoDate,
  validateLoanDateRange,
  validateOptionalNote,
} from "./lib/validation";
import { assertRateLimit } from "./lib/rateLimit";

async function enrichLoans(ctx: QueryCtx, loans: Doc<"loans">[]) {
  const today = todayIsoDate();

  return Promise.all(
    loans.map(async (loan) => {
      const [tool, lender, borrower, events] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.lenderId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
          .order("desc")
          .take(5),
      ]);

      const isOverdue = loan.status === "approved" && loan.endDate < today;
      const daysOverdue = isOverdue
        ? Math.max(1, daysBetweenIsoDates(loan.endDate, today))
        : 0;

      return {
        _id: loan._id,
        toolId: loan.toolId,
        toolName: tool?.name ?? "Removed tool",
        toolCategory: tool?.category ?? "other",
        toolDeleted: tool?.isDeleted ?? true,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        isOverdue,
        daysOverdue,
        borrowerNote: loan.borrowerNote,
        decisionNote: loan.decisionNote,
        reminderCount: loan.reminderCount,
        lastReminderSentAt: loan.lastReminderSentAt,
        createdAt: loan.createdAt,
        updatedAt: loan.updatedAt,
        approvedAt: loan.approvedAt,
        returnedAt: loan.returnedAt,
        lender: {
          displayName: lender ? firstNameOnly(lender.displayName) : "Neighbor",
          isTrustedLender: lender?.isTrustedLender ?? false,
        },
        borrower: {
          displayName: borrower
            ? firstNameOnly(borrower.displayName)
            : "Neighbor",
          maskedContact: maskEmail(borrower?.contactEmail),
        },
        automationActivity: events.map((ev) => ({
          _id: ev._id,
          eventType: ev.eventType,
          status: ev.status,
          summary: ev.summary,
          channel: ev.channel,
          createdAt: ev.createdAt,
          updatedAt: ev.updatedAt,
        })),
      };
    })
  );
}

/**
 * AUTHENTICATED MUTATION: creates a borrow request for a date range and triggers
 * the n8n Request Notification workflow asynchronously after commit.
 */
export const createRequest = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    borrowerNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const borrower = await requireOrProvisionUser(ctx);

    await assertRateLimit(ctx, {
      bucketKey: `loan_request:${borrower._id}`,
      maxRequests: 30,
      windowMs: 60 * 60 * 1000,
    });

    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing is no longer available.",
      });
    }

    if (tool.ownerId === borrower._id) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "You cannot request to borrow your own tool.",
      });
    }

    const { startDate, endDate } = validateLoanDateRange(
      args.startDate,
      args.endDate
    );
    const borrowerNote = validateOptionalNote(args.borrowerNote);

    // Ensure no approved loan overlaps the requested dates
    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "approved")
      )
      .collect();

    const conflict = approvedLoans.find((existing) =>
      datesOverlap(startDate, endDate, existing.startDate, existing.endDate)
    );

    if (conflict) {
      throw new ConvexError({
        code: "CONFLICT",
        message: `This tool is already reserved from ${conflict.startDate} to ${conflict.endDate}.`,
      });
    }

    // Prevent duplicate pending requests by the same borrower on the same tool
    const pendingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "pending")
      )
      .collect();

    if (pendingLoans.some((p) => p.borrowerId === borrower._id)) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "You already have a pending borrow request for this tool.",
      });
    }

    const lender = await ctx.db.get(tool.ownerId);
    if (!lender) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool owner account could not be found.",
      });
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      lenderId: tool.ownerId,
      borrowerId: borrower._id,
      startDate,
      endDate,
      status: "pending",
      borrowerNote,
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    const idempotencyKey = `loan.requested:${loanId}`;
    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey,
      loanId,
      eventType: "loan.requested",
      direction: "outbound_to_n8n",
      status: "pending",
      channel: "n8n_webhook",
      summary: "Request notification queued for lender",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchRequestNotification, {
      eventId,
      idempotencyKey,
      eventType: "loan.requested",
      loanId,
      toolName: tool.name,
      startDate,
      endDate,
      recipientFirstName: firstNameOnly(lender.displayName),
      recipientMaskedEmail: maskEmail(lender.contactEmail),
      counterpartyFirstName: firstNameOnly(borrower.displayName),
      occurredAt: now,
      attempt: 1,
    });

    return { _id: loanId };
  },
});

/**
 * AUTHENTICATED MUTATION: cancels caller's own pending borrow request.
 */
export const cancelRequest = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireOrProvisionUser(ctx);
    const loan = await ctx.db.get(args.loanId);

    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }

    assertOwnerOnly(currentUser, loan.borrowerId, "cancel this borrow request");

    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "INVALID_STATE",
        message: "Only pending borrow requests can be cancelled.",
      });
    }

    await ctx.db.patch(loan._id, {
      status: "cancelled",
      updatedAt: Date.now(),
    });

    return { _id: loan._id, status: "cancelled" as const };
  },
});

/**
 * AUTHENTICATED MUTATION: approves a pending request on the caller's OWN tool.
 */
export const approveRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decisionNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lender = await requireOrProvisionUser(ctx);
    const loan = await ctx.db.get(args.loanId);

    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }

    assertOwnerOnly(lender, loan.lenderId, "approve requests on this tool");

    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "INVALID_STATE",
        message: "Only pending requests can be approved.",
      });
    }

    const tool = await ctx.db.get(loan.toolId);
    if (!tool || tool.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Cannot approve request for a removed tool.",
      });
    }

    // Re-check for date overlaps atomically inside this mutation transaction
    const existingApproved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "approved")
      )
      .collect();

    const overlap = existingApproved.find((other) =>
      datesOverlap(
        loan.startDate,
        loan.endDate,
        other.startDate,
        other.endDate
      )
    );

    if (overlap) {
      throw new ConvexError({
        code: "CONFLICT",
        message: `Overlaps with an already approved loan (${overlap.startDate} to ${overlap.endDate}).`,
      });
    }

    const borrower = await ctx.db.get(loan.borrowerId);
    const now = Date.now();
    const cleanedNote = validateOptionalNote(args.decisionNote);

    await ctx.db.patch(loan._id, {
      status: "approved",
      approvedAt: now,
      decisionNote: cleanedNote,
      updatedAt: now,
    });

    await ctx.db.patch(tool._id, {
      availabilityStatus: "on_loan",
      updatedAt: now,
    });

    const idempotencyKey = `loan.approved:${loan._id}`;
    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey,
      loanId: loan._id,
      eventType: "loan.approved",
      direction: "outbound_to_n8n",
      status: "pending",
      channel: "n8n_webhook",
      summary: "Approval notification queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchRequestNotification, {
      eventId,
      idempotencyKey,
      eventType: "loan.approved",
      loanId: loan._id,
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientFirstName: borrower
        ? firstNameOnly(borrower.displayName)
        : "Neighbor",
      recipientMaskedEmail: maskEmail(borrower?.contactEmail),
      counterpartyFirstName: firstNameOnly(lender.displayName),
      occurredAt: now,
      attempt: 1,
    });

    return { _id: loan._id, status: "approved" as const };
  },
});

/**
 * AUTHENTICATED MUTATION: declines a pending request on the caller's OWN tool.
 */
export const declineRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decisionNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lender = await requireOrProvisionUser(ctx);
    const loan = await ctx.db.get(args.loanId);

    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }

    assertOwnerOnly(lender, loan.lenderId, "decline requests on this tool");

    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "INVALID_STATE",
        message: "Only pending requests can be declined.",
      });
    }

    const [tool, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
    ]);

    const now = Date.now();
    const cleanedNote = validateOptionalNote(args.decisionNote);

    await ctx.db.patch(loan._id, {
      status: "declined",
      declinedAt: now,
      decisionNote: cleanedNote,
      updatedAt: now,
    });

    const idempotencyKey = `loan.declined:${loan._id}`;
    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey,
      loanId: loan._id,
      eventType: "loan.declined",
      direction: "outbound_to_n8n",
      status: "pending",
      channel: "n8n_webhook",
      summary: "Decline notification queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchRequestNotification, {
      eventId,
      idempotencyKey,
      eventType: "loan.declined",
      loanId: loan._id,
      toolName: tool?.name ?? "Tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientFirstName: borrower
        ? firstNameOnly(borrower.displayName)
        : "Neighbor",
      recipientMaskedEmail: maskEmail(borrower?.contactEmail),
      counterpartyFirstName: firstNameOnly(lender.displayName),
      occurredAt: now,
      attempt: 1,
    });

    return { _id: loan._id, status: "declined" as const };
  },
});

/**
 * AUTHENTICATED MUTATION: marks an active (approved) loan on the caller's OWN tool as returned.
 */
export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const lender = await requireOrProvisionUser(ctx);
    const loan = await ctx.db.get(args.loanId);

    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Loan record not found.",
      });
    }

    assertOwnerOnly(lender, loan.lenderId, "mark this loan as returned");

    if (loan.status !== "approved") {
      throw new ConvexError({
        code: "INVALID_STATE",
        message: "Only active approved loans can be marked as returned.",
      });
    }

    const [tool, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
    ]);

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      returnedAt: now,
      updatedAt: now,
    });

    // Return tool to "available" only if no other approved loan remains active on it
    if (tool && !tool.isDeleted) {
      const remainingApproved = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) =>
          q.eq("toolId", tool._id).eq("status", "approved")
        )
        .collect();

      if (remainingApproved.length === 0) {
        await ctx.db.patch(tool._id, {
          availabilityStatus: "available",
          updatedAt: now,
        });
      }
    }

    const idempotencyKey = `loan.returned:${loan._id}`;
    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey,
      loanId: loan._id,
      eventType: "loan.returned",
      direction: "outbound_to_n8n",
      status: "pending",
      channel: "n8n_webhook",
      summary: "Return confirmation queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchRequestNotification, {
      eventId,
      idempotencyKey,
      eventType: "loan.returned",
      loanId: loan._id,
      toolName: tool?.name ?? "Tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientFirstName: borrower
        ? firstNameOnly(borrower.displayName)
        : "Neighbor",
      recipientMaskedEmail: maskEmail(borrower?.contactEmail),
      counterpartyFirstName: firstNameOnly(lender.displayName),
      occurredAt: now,
      attempt: 1,
    });

    return { _id: loan._id, status: "returned" as const };
  },
});

/**
 * AUTHENTICATED QUERY: returns borrow requests submitted by the current user.
 */
export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", currentUser._id))
      .order("desc")
      .collect();

    return enrichLoans(ctx, loans);
  },
});

/**
 * AUTHENTICATED QUERY: returns borrow requests received on the current user's tools.
 */
export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", currentUser._id))
      .order("desc")
      .collect();

    return enrichLoans(ctx, loans);
  },
});

/**
 * ADMIN-ONLY QUERY: returns all loans across the neighborhood with automation activity.
 */
export const listAllForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminUser(ctx);

    const loans = await ctx.db.query("loans").order("desc").collect();
    return enrichLoans(ctx, loans);
  },
});
