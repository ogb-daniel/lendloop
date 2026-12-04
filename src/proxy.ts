import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

function isProtectedPath(pathname: string): boolean {
  return pathname === "/board" || pathname.startsWith("/board/");
}

function buildContentSecurityPolicy(): string {
  const isDev = process.env.NODE_ENV !== "production";
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  const convexSiteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL?.trim();

  const connectOrigins = [
    "'self'",
    "https://*.clerk.accounts.dev",
    "https://*.clerk.com",
    "https://clerk-telemetry.com",
    "https://*.convex.cloud",
    "wss://*.convex.cloud",
    ...(isDev
      ? [
          "http://127.0.0.1:*",
          "ws://127.0.0.1:*",
          "http://localhost:*",
          "ws://localhost:*",
        ]
      : []),
  ];

  if (convexUrl) {
    try {
      const parsed = new URL(convexUrl);
      connectOrigins.push(parsed.origin);
      connectOrigins.push(parsed.origin.replace(/^http/, "ws"));
    } catch {
      // Ignore malformed env value
    }
  }

  if (convexSiteUrl) {
    try {
      connectOrigins.push(new URL(convexSiteUrl).origin);
    } catch {
      // Ignore malformed env value
    }
  }

  // TODO(security): Replace 'unsafe-inline' with per-request CSP nonces via Clerk's
  // strict CSP nonce mode once deployed on a custom production domain with TLS termination.
  // Note: 'unsafe-eval' is enabled strictly in local development for Next.js/Turbopack
  // Fast Refresh hydration and is never emitted in production builds.
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isDev ? ["'unsafe-eval'"] : []),
    "https://*.clerk.accounts.dev",
    "https://*.clerk.com",
    "https://challenges.cloudflare.com",
  ].join(" ");

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob: https://img.clerk.com https://images.clerk.dev",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "worker-src 'self' blob:",
    "frame-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com",
    `connect-src ${Array.from(new Set(connectOrigins)).join(" ")}`,
  ];

  return directives.join("; ");
}

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy());
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );
  return response;
}

const hasClerkKeys = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY.includes("replace_me") &&
    process.env.CLERK_SECRET_KEY &&
    !process.env.CLERK_SECRET_KEY.includes("replace_me")
);

const clerkHandler = clerkMiddleware(async (auth, request) => {
  if (isProtectedPath(request.nextUrl.pathname)) {
    await auth.protect();
  }
  const response = NextResponse.next();
  return applySecurityHeaders(response);
});

export default function proxy(request: NextRequest, event: never) {
  // Canonicalize 127.0.0.1 -> localhost in local dev so Clerk's internal
  // x-middleware-rewrite header matches Next.js's bound hostname (`-H localhost`)
  // and never triggers a self-proxy loop or split-cookie auth state.
  if (
    process.env.NODE_ENV !== "production" &&
    request.nextUrl.hostname === "127.0.0.1"
  ) {
    const canonical = request.nextUrl.clone();
    canonical.hostname = "localhost";
    return applySecurityHeaders(NextResponse.redirect(canonical));
  }

  if (!hasClerkKeys) {
    // Allow public routes to load cleanly when running a fresh clone before setting Clerk keys,
    // while failing closed on protected routes by redirecting to /sign-in setup guidance.
    if (isProtectedPath(request.nextUrl.pathname)) {
      const signInUrl = new URL("/sign-in", request.url);
      return applySecurityHeaders(NextResponse.redirect(signInUrl));
    }
    return applySecurityHeaders(NextResponse.next());
  }

  return clerkHandler(request, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
