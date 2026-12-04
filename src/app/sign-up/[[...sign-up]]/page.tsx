import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { BrandMark } from "@/components/ui/brand-mark";
import { getClerkPublishableKey } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function SignUpPage() {
  const hasClerk = Boolean(getClerkPublishableKey());

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--surface-canvas)] px-4 py-12">
      <div className="mb-8">
        <BrandMark href="/" />
      </div>

      {hasClerk ? (
        <SignUp
          path="/sign-up"
          routing="path"
          signInUrl="/sign-in"
          forceRedirectUrl="/board"
        />
      ) : (
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <h1 className="text-lg font-semibold text-slate-900">
            Clerk environment variables required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Add your Clerk keys to{" "}
            <code className="font-mono text-xs">.env.local</code> to create a
            neighbor account.
          </p>
          <Link
            href="/"
            className="btn-tactile mt-5 inline-flex rounded-lg bg-[#0f766e] px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59]"
          >
            Return to public catalog
          </Link>
        </div>
      )}
    </div>
  );
}
