import { ConvexError } from "convex/values";
import type { UserIdentity } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sanitizeText } from "./validation";
import { VALIDATION_LIMITS } from "./constants";

export type UserRole = "user" | "admin";

type AuthCtx = QueryCtx | MutationCtx;

interface ClerkMetadataClaim {
  role?: unknown;
}

/**
 * Extracts a verified role from Clerk JWT custom claims.
 * Clerk `publicMetadata` can only be mutated server-side or via the Clerk Dashboard,
 * so injecting `{ "metadata": "{{user.public_metadata}}" }` into the Convex JWT
 * template allows trusted backend role propagation.
 * Returns `null` when the JWT template does not carry a role claim (falling back to DB role).
 */
export function extractTrustedRoleFromIdentity(
  identity: UserIdentity
): UserRole | null {
  const claims = identity as Record<string, unknown>;
  const directRole = claims.role;
  if (directRole === "admin" || directRole === "user") {
    return directRole;
  }

  const metadata = claims.metadata as ClerkMetadataClaim | undefined;
  if (metadata && (metadata.role === "admin" || metadata.role === "user")) {
    return metadata.role;
  }

  const publicMetadata = claims.publicMetadata as ClerkMetadataClaim | undefined;
  if (
    publicMetadata &&
    (publicMetadata.role === "admin" || publicMetadata.role === "user")
  ) {
    return publicMetadata.role;
  }

  return null;
}

export function deriveDisplayName(identity: UserIdentity): string {
  const candidates = [
    identity.name,
    identity.givenName,
    identity.nickname,
    identity.email ? identity.email.split("@")[0] : undefined,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const cleaned = sanitizeText(candidate);
      if (cleaned.length > 0) {
        return cleaned.slice(0, VALIDATION_LIMITS.displayNameMax);
      }
    }
  }
  return "Neighbor";
}

/**
 * Resolves the currently authenticated user's identity and effective role.
 * Fails closed with UNAUTHENTICATED if no verified JWT is present.
 */
export async function requireIdentity(ctx: AuthCtx): Promise<UserIdentity> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || !identity.subject) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
    });
  }
  return identity;
}

/**
 * Resolves the user document for read-only queries (cannot insert if missing).
 * Applies JWT role claim override if present so Clerk role revocations take effect immediately.
 */
export async function requireAuthenticatedUser(
  ctx: AuthCtx
): Promise<Doc<"users">> {
  const identity = await requireIdentity(ctx);
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();

  if (!user) {
    throw new ConvexError({
      code: "USER_NOT_PROVISIONED",
      message: "User profile is still syncing. Please retry in a moment.",
    });
  }

  const jwtRole = extractTrustedRoleFromIdentity(identity);
  if (jwtRole && jwtRole !== user.role) {
    return { ...user, role: jwtRole };
  }

  return user;
}

/**
 * Ensures the authenticated user exists in Convex (for mutations) and synchronizes
 * their verified role from Clerk JWT claims if configured.
 */
export async function requireOrProvisionUser(
  ctx: MutationCtx
): Promise<Doc<"users">> {
  const identity = await requireIdentity(ctx);
  const now = Date.now();
  const jwtRole = extractTrustedRoleFromIdentity(identity);
  const displayName = deriveDisplayName(identity);
  const contactEmail =
    typeof identity.email === "string" && identity.email.includes("@")
      ? sanitizeText(identity.email).toLowerCase()
      : undefined;

  const existing = await ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();

  if (existing) {
    const resolvedRole: UserRole = jwtRole ?? existing.role;
    const needsUpdate =
      existing.role !== resolvedRole ||
      existing.displayName !== displayName ||
      (contactEmail !== undefined && existing.contactEmail !== contactEmail);

    if (needsUpdate) {
      await ctx.db.patch(existing._id, {
        role: resolvedRole,
        displayName,
        ...(contactEmail !== undefined ? { contactEmail } : {}),
        updatedAt: now,
      });
      return {
        ...existing,
        role: resolvedRole,
        displayName,
        contactEmail: contactEmail ?? existing.contactEmail,
        updatedAt: now,
      };
    }
    return existing;
  }

  const newRole: UserRole = jwtRole ?? "user";
  const userId = await ctx.db.insert("users", {
    clerkUserId: identity.subject,
    displayName,
    contactEmail,
    role: newRole,
    isTrustedLender: false,
    createdAt: now,
    updatedAt: now,
  });

  const created = await ctx.db.get(userId);
  if (!created) {
    throw new ConvexError({
      code: "INTERNAL_ERROR",
      message: "Failed to provision user profile.",
    });
  }
  return created;
}

export async function requireAdminUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireAuthenticatedUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Administrator role required for this action.",
    });
  }
  return user;
}

export async function requireAdminMutationUser(
  ctx: MutationCtx
): Promise<Doc<"users">> {
  const user = await requireOrProvisionUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Administrator role required for this action.",
    });
  }
  return user;
}

export function assertOwnerOrAdmin(
  user: Doc<"users">,
  ownerId: Id<"users">,
  resourceLabel: string
): void {
  if (user._id !== ownerId && user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `You do not have permission to modify this ${resourceLabel}.`,
    });
  }
}

export function assertOwnerOnly(
  user: Doc<"users">,
  ownerId: Id<"users">,
  actionLabel: string
): void {
  if (user._id !== ownerId) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `Only the resource owner can ${actionLabel}.`,
    });
  }
}
