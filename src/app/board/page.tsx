import { auth } from "@clerk/nextjs/server";
import { LockSimple } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LendingBoard } from "@/components/board/lending-board";
import { BrandMark } from "@/components/ui/brand-mark";
import { isAppConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function BoardPage() {
  if (!isAppConfigured()) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-canvas)] px-4 py-12">
        <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <BrandMark href="/" />
          <div className="mt-6 flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f0fdfa] text-[#0f766e]">
              <LockSimple className="h-4 w-4" weight="regular" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900">
                Configure Clerk and Convex to access the board
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Set <code className="font-mono text-xs">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>,{" "}
                <code className="font-mono text-xs">CLERK_SECRET_KEY</code>, and{" "}
                <code className="font-mono text-xs">NEXT_PUBLIC_CONVEX_URL</code>{" "}
                in <code className="font-mono text-xs">.env.local</code>, then
                restart the dev server.
              </p>
              <Link
                href="/"
                className="btn-tactile mt-4 inline-flex rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                Back to public page
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  return <LendingBoard />;
}
