import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { userRoleValidator } from "./schema";
import {
  extractTrustedRoleFromIdentity,
  requireAdminMutationUser,
  requireAdminUser,
  requireOrProvisionUser,
} from "./lib/auth";
import { maskEmail } from "./lib/validation";

/**
 * Called automatically when a user signs in via Clerk to ensure their Convex
 * profile exists and mirrors any verified role claim from Clerk `publicMetadata`.
 * Never accepts `role` or `isTrustedLender` from the client.
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireOrProvisionUser(ctx);
    return {
      _id: user._id,
      displayName: user.displayName,
      maskedEmail: maskEmail(user.contactEmail),
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});

/**
 * Returns the authenticated user's own profile (PII-minimized), or null if signed out.
 */
export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !identity.subject) {
      return null;
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
      .unique();

    if (!user) {
      return null;
    }

    const jwtRole = extractTrustedRoleFromIdentity(identity);
    return {
      _id: user._id,
      displayName: user.displayName,
      maskedEmail: maskEmail(user.contactEmail),
      role: jwtRole ?? user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});

/**
 * Admin-only: lists all registered neighbors so admins can manage the "Trusted Lender" badge.
 */
export const listUsersForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminUser(ctx);

    const [users, tools, loans] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("tools").collect(),
      ctx.db.query("loans").collect(),
    ]);

    const activeToolCountByUser = new Map<string, number>();
    for (const tool of tools) {
      if (!tool.isDeleted) {
        const key = String(tool.ownerId);
        activeToolCountByUser.set(key, (activeToolCountByUser.get(key) ?? 0) + 1);
      }
    }

    const completedLoansByLender = new Map<string, number>();
    for (const loan of loans) {
      if (loan.status === "returned") {
        const key = String(loan.lenderId);
        completedLoansByLender.set(
          key,
          (completedLoansByLender.get(key) ?? 0) + 1
        );
      }
    }

    return users
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((u) => ({
        _id: u._id,
        displayName: u.displayName,
        maskedEmail: maskEmail(u.contactEmail),
        role: u.role,
        isTrustedLender: u.isTrustedLender,
        activeListingsCount: activeToolCountByUser.get(String(u._id)) ?? 0,
        completedLendsCount: completedLoansByLender.get(String(u._id)) ?? 0,
        createdAt: u.createdAt,
      }));
  },
});

/**
 * Admin-only: marks or unmarks a neighbor as a "Trusted Lender" and writes an audit entry.
 */
export const setTrustedLender = mutation({
  args: {
    targetUserId: v.id("users"),
    isTrustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdminMutationUser(ctx);

    const target = await ctx.db.get(args.targetUserId);
    if (!target) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Neighbor account not found.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(target._id, {
      isTrustedLender: args.isTrustedLender,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      action: args.isTrustedLender
        ? "admin.grant_trusted_lender"
        : "admin.revoke_trusted_lender",
      targetType: "user",
      targetId: String(target._id),
      metadata: JSON.stringify({ isTrustedLender: args.isTrustedLender }),
      createdAt: now,
    });

    return {
      _id: target._id,
      isTrustedLender: args.isTrustedLender,
    };
  },
});

/**
 * Server/CLI-only internal mutation to promote or demote a user role during local setup
 * when Clerk custom JWT session claims are not yet configured.
 * Cannot be invoked from client browsers.
 */
export const setRoleByClerkId = internalMutation({
  args: {
    clerkUserId: v.string(),
    role: userRoleValidator,
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId)
      )
      .unique();

    if (!user) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "No user found with that Clerk ID.",
      });
    }

    await ctx.db.patch(user._id, {
      role: args.role,
      updatedAt: Date.now(),
    });

    return { _id: user._id, role: args.role };
  },
});
