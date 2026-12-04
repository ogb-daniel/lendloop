import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { toolCategoryValidator, toolConditionValidator } from "./schema";
import {
  assertOwnerOnly,
  assertOwnerOrAdmin,
  requireAuthenticatedUser,
  requireOrProvisionUser,
} from "./lib/auth";
import {
  firstNameOnly,
  validateOptionalNote,
  validateToolInput,
} from "./lib/validation";
import { assertRateLimit } from "./lib/rateLimit";

/**
 * PUBLIC READ-ONLY QUERY (unauthenticated).
 * Strict data minimization: returns ONLY `_id`, `name`, and `category` of
 * currently available tools. Zero owner IDs, names, emails, or descriptions.
 */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const availableTools = await ctx.db
      .query("tools")
      .withIndex("by_deleted_availability", (q) =>
        q.eq("isDeleted", false).eq("availabilityStatus", "available")
      )
      .collect();

    return availableTools
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
      }));
  },
});

/**
 * AUTHENTICATED QUERY: returns all active neighborhood tools with availability status,
 * optional category filter, condition, description, and Trusted Lender status.
 * Never returns lender email addresses or Clerk IDs.
 */
export const listAll = query({
  args: {
    category: v.optional(toolCategoryValidator),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_deleted_category", (q) =>
            q.eq("isDeleted", false).eq("category", args.category!)
          )
          .collect()
      : await ctx.db
          .query("tools")
          .withIndex("by_deleted_availability", (q) =>
            q.eq("isDeleted", false)
          )
          .collect();

    const ownerIds = Array.from(new Set(tools.map((t) => t.ownerId)));
    const owners = await Promise.all(ownerIds.map((id) => ctx.db.get(id)));
    const ownerMap = new Map(
      owners
        .filter((u): u is NonNullable<typeof u> => u !== null)
        .map((u) => [String(u._id), u])
    );

    return tools
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((tool) => {
        const owner = ownerMap.get(String(tool.ownerId));
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          availabilityStatus: tool.availabilityStatus,
          createdAt: tool.createdAt,
          updatedAt: tool.updatedAt,
          isOwner: tool.ownerId === currentUser._id,
          canRemove:
            tool.ownerId === currentUser._id || currentUser.role === "admin",
          lender: {
            displayName: owner ? firstNameOnly(owner.displayName) : "Neighbor",
            isTrustedLender: owner?.isTrustedLender ?? false,
          },
        };
      });
  },
});

/**
 * AUTHENTICATED QUERY: returns only the current user's own active listings.
 */
export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const myTools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", currentUser._id))
      .collect();

    const active = myTools
      .filter((t) => !t.isDeleted)
      .sort((a, b) => b.createdAt - a.createdAt);

    const pendingCounts = await Promise.all(
      active.map(async (tool) => {
        const pending = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) =>
            q.eq("toolId", tool._id).eq("status", "pending")
          )
          .collect();
        return pending.length;
      })
    );

    return active.map((tool, index) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      availabilityStatus: tool.availabilityStatus,
      pendingRequestCount: pendingCounts[index] ?? 0,
      createdAt: tool.createdAt,
      updatedAt: tool.updatedAt,
    }));
  },
});

/**
 * AUTHENTICATED MUTATION: creates a new tool owned strictly by the caller.
 */
export const create = mutation({
  args: {
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireOrProvisionUser(ctx);

    await assertRateLimit(ctx, {
      bucketKey: `tool_create:${currentUser._id}`,
      maxRequests: 25,
      windowMs: 60 * 60 * 1000,
    });

    const validated = validateToolInput({
      name: args.name,
      description: args.description,
    });

    const now = Date.now();
    const toolId = await ctx.db.insert("tools", {
      ownerId: currentUser._id,
      name: validated.name,
      category: args.category,
      condition: args.condition,
      description: validated.description,
      availabilityStatus: "available",
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    });

    return { _id: toolId };
  },
});

/**
 * AUTHENTICATED MUTATION: edits a tool. Strictly restricted to the tool owner.
 */
export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireOrProvisionUser(ctx);
    const tool = await ctx.db.get(args.toolId);

    if (!tool || tool.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }

    assertOwnerOnly(currentUser, tool.ownerId, "edit this listing");

    const validated = validateToolInput({
      name: args.name,
      description: args.description,
    });

    await ctx.db.patch(tool._id, {
      name: validated.name,
      category: args.category,
      condition: args.condition,
      description: validated.description,
      updatedAt: Date.now(),
    });

    return { _id: tool._id };
  },
});

/**
 * AUTHENTICATED MUTATION: removes (soft-deletes) a tool.
 * Permitted for the tool owner OR an admin (with audit logging for admin removals).
 */
export const remove = mutation({
  args: {
    toolId: v.id("tools"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireOrProvisionUser(ctx);
    const tool = await ctx.db.get(args.toolId);

    if (!tool || tool.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }

    assertOwnerOrAdmin(currentUser, tool.ownerId, "listing");

    const isAdminRemoval =
      currentUser.role === "admin" && tool.ownerId !== currentUser._id;

    // Prevent owners from accidentally deleting a tool that is currently out on loan
    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "approved")
      )
      .collect();

    if (!isAdminRemoval && activeLoans.length > 0) {
      throw new ConvexError({
        code: "CONFLICT",
        message:
          "Mark active loans as returned before removing this tool listing.",
      });
    }

    const now = Date.now();
    const cleanedReason = validateOptionalNote(args.reason);

    await ctx.db.patch(tool._id, {
      isDeleted: true,
      deletedAt: now,
      deletedBy: currentUser._id,
      deletionReason: cleanedReason,
      updatedAt: now,
    });

    // Cancel any open pending requests on the removed tool so borrowers see an accurate state
    const pendingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "pending")
      )
      .collect();

    for (const pending of pendingLoans) {
      await ctx.db.patch(pending._id, {
        status: "cancelled",
        decisionNote: isAdminRemoval
          ? "Listing removed by administrator."
          : "Listing removed by owner.",
        updatedAt: now,
      });
    }

    if (isAdminRemoval) {
      await ctx.db.insert("auditLogs", {
        actorUserId: currentUser._id,
        action: "admin.remove_tool",
        targetType: "tool",
        targetId: String(tool._id),
        metadata: JSON.stringify({
          toolName: tool.name,
          reason: cleanedReason ?? "Removed by administrator",
        }),
        createdAt: now,
      });
    }

    return { _id: tool._id, removedByAdmin: isAdminRemoval };
  },
});
