import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

export interface RateLimitOptions {
  bucketKey: string;
  maxRequests: number;
  windowMs: number;
}

/**
 * Simple fixed-window rate limiter persisted in Convex.
 * Fails closed with RATE_LIMITED when caller exceeds quota.
 */
export async function enforceRateLimit(
  ctx: MutationCtx,
  options: RateLimitOptions
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const now = Date.now();
  const existing = await ctx.db
    .query("rateLimits")
    .withIndex("by_bucket", (q) => q.eq("bucketKey", options.bucketKey))
    .unique();

  if (!existing || now - existing.windowStart >= options.windowMs) {
    if (existing) {
      await ctx.db.patch(existing._id, {
        windowStart: now,
        count: 1,
      });
    } else {
      await ctx.db.insert("rateLimits", {
        bucketKey: options.bucketKey,
        windowStart: now,
        count: 1,
      });
    }
    return {
      allowed: true,
      remaining: Math.max(0, options.maxRequests - 1),
      resetAt: now + options.windowMs,
    };
  }

  if (existing.count >= options.maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: existing.windowStart + options.windowMs,
    };
  }

  const nextCount = existing.count + 1;
  await ctx.db.patch(existing._id, { count: nextCount });
  return {
    allowed: true,
    remaining: Math.max(0, options.maxRequests - nextCount),
    resetAt: existing.windowStart + options.windowMs,
  };
}

export async function assertRateLimit(
  ctx: MutationCtx,
  options: RateLimitOptions
): Promise<void> {
  const result = await enforceRateLimit(ctx, options);
  if (!result.allowed) {
    throw new ConvexError({
      code: "RATE_LIMITED",
      message: "Too many requests. Please wait a moment and try again.",
    });
  }
}
