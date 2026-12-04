"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { MotionConfig } from "motion/react";
import { useMemo, type ReactNode } from "react";
import { getClerkPublishableKey, getConvexUrl } from "@/lib/env";

function ConvexClerkBridge({
  convexUrl,
  children,
}: {
  convexUrl: string;
  children: ReactNode;
}) {
  const client = useMemo(() => new ConvexReactClient(convexUrl), [convexUrl]);

  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const clerkKey = getClerkPublishableKey();
  const convexUrl = getConvexUrl();

  const inner =
    clerkKey && convexUrl ? (
      <ClerkProvider
        publishableKey={clerkKey}
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        signInFallbackRedirectUrl="/board"
        signUpFallbackRedirectUrl="/board"
        afterSignOutUrl="/"
      >
        <ConvexClerkBridge convexUrl={convexUrl}>{children}</ConvexClerkBridge>
      </ClerkProvider>
    ) : clerkKey ? (
      <ClerkProvider
        publishableKey={clerkKey}
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        signInFallbackRedirectUrl="/board"
        signUpFallbackRedirectUrl="/board"
        afterSignOutUrl="/"
      >
        {children}
      </ClerkProvider>
    ) : (
      children
    );

  return <MotionConfig reducedMotion="user">{inner}</MotionConfig>;
}
