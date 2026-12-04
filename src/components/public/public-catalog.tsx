"use client";

import { api } from "@convex/_generated/api";
import { LockSimple, Toolbox } from "@phosphor-icons/react";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { CategoryBadge } from "@/components/ui/badges";
import { getConvexUrl } from "@/lib/env";
import type { ToolCategory } from "@/lib/format";

function PublicCatalogLive({ convexUrl }: { convexUrl: string }) {
  const tools = useQuery(api.tools.listPublicAvailable);
  const [slowConnection, setSlowConnection] = useState(false);

  useEffect(() => {
    if (tools !== undefined) return;
    const timer = setTimeout(() => setSlowConnection(true), 5000);
    return () => clearTimeout(timer);
  }, [tools]);

  if (tools === undefined) {
    return (
      <div className="space-y-4">
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-label="Loading available tools"
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
              <div className="mt-3 h-5 w-24 animate-pulse rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
        {slowConnection ? (
          <p className="text-xs text-slate-600">
            Still connecting to Convex at{" "}
            <code className="font-mono">{convexUrl}</code>. Confirm{" "}
            <code className="font-mono">npx convex dev</code> is running cleanly
            with functions pushed, and restart{" "}
            <code className="font-mono">npm run dev</code> if{" "}
            <code className="font-mono">.env.local</code> was updated.
          </p>
        ) : null}
      </div>
    );
  }

  if (tools.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Toolbox className="h-5 w-5" weight="regular" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-900">
          No tools listed yet
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
          Sign in to list the first tool on your neighborhood board or run the
          local seed helper from the README.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <article
          key={tool._id}
          className="card-hover flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
        >
          <h3 className="text-[15px] font-semibold leading-snug text-slate-900">
            {tool.name}
          </h3>
          <div className="mt-3 flex items-center justify-between gap-2">
            <CategoryBadge category={tool.category as ToolCategory} />
            <span className="text-xs font-medium text-emerald-700">
              Available
            </span>
          </div>
        </article>
      ))}
    </div>
  );
}

export function PublicCatalog() {
  const convexUrl = getConvexUrl();

  return (
    <section
      id="available-tools"
      className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8"
      aria-labelledby="catalog-heading"
    >
      <div className="mb-8 flex flex-col gap-2">
        <h2
          id="catalog-heading"
          className="text-2xl font-semibold tracking-tight text-slate-900"
        >
          Available right now
        </h2>
        <p className="max-w-[60ch] text-sm text-slate-600">
          Read-only preview showing tool name and category only. Owner profiles,
          condition notes, and borrow requests stay private until you sign in.
        </p>
      </div>

      {convexUrl ? (
        <PublicCatalogLive convexUrl={convexUrl} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f0fdfa] text-[#0f766e]">
              <LockSimple className="h-4 w-4" weight="regular" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Connect Convex to load live neighborhood listings
              </h3>
              <p className="mt-1 max-w-[65ch] text-sm text-slate-600">
                Copy <code className="font-mono text-xs">.env.example</code> to{" "}
                <code className="font-mono text-xs">.env.local</code>, run{" "}
                <code className="font-mono text-xs">npx convex dev</code>, and
                optionally seed sample tools with{" "}
                <code className="font-mono text-xs">
                  npx convex run seed:seedNeighborhoodDemo
                </code>
                .
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
