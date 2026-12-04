import { BellRinging, CalendarCheck, Toolbox } from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import { AuthCta } from "@/components/public/auth-cta";
import { PublicCatalog } from "@/components/public/public-catalog";
import { BrandMark } from "@/components/ui/brand-mark";

export default function PublicHomePage() {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--surface-canvas)]">
      {/* Single-line navigation bar (64px height) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <BrandMark href="/" />
          <nav
            aria-label="Primary"
            className="flex items-center gap-5 sm:gap-6"
          >
            <a
              href="#available-tools"
              className="hidden text-sm font-medium text-slate-700 hover:text-slate-900 sm:inline-block"
            >
              Available tools
            </a>
            <AuthCta size="nav" />
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Asymmetric Split Hero (fits initial viewport without scroll) */}
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6 md:pt-14 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="space-y-6 lg:col-span-5">
              <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl">
                Borrow what you need. Lend what you don&apos;t.
              </h1>
              <p className="max-w-[42ch] text-base leading-relaxed text-slate-600">
                Share power tools, garden gear, and kitchen essentials with
                neighbors on your block.
              </p>
              <div className="pt-1">
                <AuthCta size="hero" />
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
                <Image
                  src="/images/hero-tools.jpg"
                  alt="Neatly organized neighborhood workshop pegboard holding a cordless drill, pruning shears, spirit level, coiled extension cord, and camping lantern"
                  width={1376}
                  height={768}
                  priority
                  className="h-auto w-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Live Read-Only Public Available Tools Catalog (Name + Category ONLY) */}
        <div className="border-t border-slate-200 bg-white/60">
          <PublicCatalog />
        </div>

        {/* How LendLoop Works (border-t hairline rhythm, no repeated card grid) */}
        <section
          aria-labelledby="how-it-works-heading"
          className="border-t border-slate-200 bg-[var(--surface-canvas)]"
        >
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
            <h2
              id="how-it-works-heading"
              className="text-xl font-semibold tracking-tight text-slate-900"
            >
              Built for neighborly trust and clear handoffs
            </h2>

            <div className="mt-8 grid grid-cols-1 gap-8 border-t border-slate-200 pt-8 md:grid-cols-3">
              <div className="space-y-2">
                <Toolbox
                  className="h-5 w-5 text-[#0f766e]"
                  weight="regular"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-slate-900">
                  Private by default
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Public visitors see only available tool names and categories.
                  Owner details stay hidden behind Clerk sign-in.
                </p>
              </div>

              <div className="space-y-2">
                <CalendarCheck
                  className="h-5 w-5 text-[#0f766e]"
                  weight="regular"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-slate-900">
                  Owner-controlled approvals
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Pick exact borrow dates, approve or decline requests on your
                  own tools, and mark returns in one click.
                </p>
              </div>

              <div className="space-y-2">
                <BellRinging
                  className="h-5 w-5 text-[#0f766e]"
                  weight="regular"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-slate-900">
                  Automated n8n reminders
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Signed webhooks notify neighbors on every status change and
                  send daily reminders if a tool runs overdue.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 py-6 text-xs text-slate-600 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <span className="font-medium text-slate-900">LendLoop</span>
          <span>
            Neighborhood tool lending with Next.js, Clerk, Convex, and n8n.
          </span>
        </div>
      </footer>
    </div>
  );
}
