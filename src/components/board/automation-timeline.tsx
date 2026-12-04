"use client";

import { BellRinging, CheckCircle, Clock, WarningCircle } from "@phosphor-icons/react";
import { formatRelativeTime } from "@/lib/format";

export interface LoanAutomationItem {
  _id: string;
  eventType: string;
  status: "pending" | "sent" | "delivered" | "failed";
  summary: string;
  channel?: string;
  createdAt: number;
  updatedAt: number;
}

export function AutomationTimeline({
  events,
}: {
  events: LoanAutomationItem[];
}) {
  if (!events || events.length === 0) {
    return null;
  }

  const latest = events[0];
  if (!latest) return null;

  return (
    <div className="mt-3 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <BellRinging
            className="h-3.5 w-3.5 text-[#0f766e]"
            weight="regular"
            aria-hidden="true"
          />
          Automation activity
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          {formatRelativeTime(latest.updatedAt)}
        </span>
      </div>

      <ul className="mt-2 space-y-1.5">
        {events.slice(0, 3).map((ev) => (
          <li
            key={ev._id}
            className="flex items-start justify-between gap-2 text-xs text-slate-700"
          >
            <span className="inline-flex items-start gap-1.5">
              {ev.status === "failed" ? (
                <WarningCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                  weight="fill"
                  aria-hidden="true"
                />
              ) : ev.status === "pending" ? (
                <Clock
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500"
                  weight="regular"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0f766e]"
                  weight="fill"
                  aria-hidden="true"
                />
              )}
              <span className={ev.status === "failed" ? "text-rose-800" : ""}>
                {ev.summary}
              </span>
            </span>
            <span className="shrink-0 text-[11px] text-slate-500">
              {formatRelativeTime(ev.updatedAt)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
