"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import { ArrowRight } from "@phosphor-icons/react";
import Link from "next/link";
import { getClerkPublishableKey } from "@/lib/env";

function ClerkAwareAction({ size }: { size: "nav" | "hero" }) {
  const { isLoaded, isSignedIn } = useAuth();

  if (isLoaded && isSignedIn) {
    return (
      <div className="inline-flex items-center gap-3">
        <Link
          href="/board"
          className={`btn-tactile inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0f766e] font-medium text-white hover:bg-[#115e59] ${
            size === "hero" ? "px-5 py-3 text-sm" : "px-3.5 py-2 text-sm"
          }`}
        >
          Open lending board
          <ArrowRight className="h-4 w-4" weight="bold" aria-hidden="true" />
        </Link>
        {size === "nav" ? <UserButton /> : null}
      </div>
    );
  }

  return (
    <SignInButton mode="redirect" forceRedirectUrl="/board">
      <button
        type="button"
        className={`btn-tactile inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0f766e] font-medium text-white hover:bg-[#115e59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e] focus-visible:ring-offset-2 ${
          size === "hero" ? "px-5 py-3 text-sm" : "px-3.5 py-2 text-sm"
        }`}
      >
        Sign in to lend or borrow
        <ArrowRight className="h-4 w-4" weight="bold" aria-hidden="true" />
      </button>
    </SignInButton>
  );
}

export function AuthCta({ size = "hero" }: { size?: "nav" | "hero" }) {
  const hasClerk = Boolean(getClerkPublishableKey());

  if (!hasClerk) {
    return (
      <Link
        href="/sign-in"
        className={`btn-tactile inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0f766e] font-medium text-white hover:bg-[#115e59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f766e] focus-visible:ring-offset-2 ${
          size === "hero" ? "px-5 py-3 text-sm" : "px-3.5 py-2 text-sm"
        }`}
      >
        Sign in to lend or borrow
        <ArrowRight className="h-4 w-4" weight="bold" aria-hidden="true" />
      </Link>
    );
  }

  return <ClerkAwareAction size={size} />;
}
