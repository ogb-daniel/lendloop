export function getClerkPublishableKey(): string | null {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  if (!key || key.includes("replace_me")) {
    return null;
  }
  return key;
}

export function getConvexUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (!url || url.includes("your-deployment")) {
    return null;
  }
  return url;
}

export function isAppConfigured(): boolean {
  return Boolean(getClerkPublishableKey() && getConvexUrl());
}
