"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  BellRinging,
  CheckCircle,
  SealCheck,
  ShieldCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import {
  AutomationTimeline,
  type LoanAutomationItem,
} from "@/components/board/automation-timeline";
import {
  AdminRoleBadge,
  LoanStatusBadge,
  TrustedLenderBadge,
} from "@/components/ui/badges";
import {
  extractFriendlyError,
  formatDateRange,
  formatRelativeTime,
  type LoanStatus,
} from "@/lib/format";

export function AdminPanel({
  onNotice,
}: {
  onNotice: (message: string, tone?: "success" | "error") => void;
}) {
  const allLoans = useQuery(api.loans.listAllForAdmin);
  const allUsers = useQuery(api.users.listUsersForAdmin);
  const automationFeed = useQuery(api.n8n.listRecentAutomationEvents, {});
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  async function handleToggleTrusted(
    targetUserId: Id<"users">,
    nextValue: boolean,
    displayName: string
  ) {
    setBusyUserId(String(targetUserId));
    try {
      await setTrustedLender({ targetUserId, isTrustedLender: nextValue });
      onNotice(
        nextValue
          ? `${displayName} marked as Trusted Lender.`
          : `Removed Trusted Lender badge from ${displayName}.`,
        "success"
      );
    } catch (err) {
      onNotice(extractFriendlyError(err), "error");
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <div className="space-y-10">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" weight="regular" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Administrator oversight
              </h2>
              <p className="text-sm text-slate-600">
                Server-enforced RBAC view of all neighborhood loans, Trusted
                Lender designations, and n8n automation health.
              </p>
            </div>
          </div>
          {automationFeed ? (
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800">
                Delivered: {automationFeed.summary.deliveredOrSent}
              </span>
              <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-rose-800">
                Failed: {automationFeed.summary.failed}
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700">
                Pending: {automationFeed.summary.pending}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Trusted Lender Management */}
      <section aria-labelledby="admin-lenders-heading" className="space-y-4">
        <div>
          <h3
            id="admin-lenders-heading"
            className="text-base font-semibold text-slate-900"
          >
            Neighbors and Trusted Lender status
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            Emails are masked in the UI. Every Trusted Lender update is written
            to the Convex audit log.
          </p>
        </div>

        {allUsers === undefined ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : allUsers.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No neighbor accounts registered yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {allUsers.map((neighbor) => {
              const isBusy = busyUserId === String(neighbor._id);
              return (
                <div
                  key={neighbor._id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {neighbor.displayName}
                      </span>
                      {neighbor.role === "admin" ? <AdminRoleBadge /> : null}
                      {neighbor.isTrustedLender ? <TrustedLenderBadge /> : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {neighbor.maskedEmail ? `${neighbor.maskedEmail} · ` : ""}
                      {neighbor.activeListingsCount} active listings ·{" "}
                      {neighbor.completedLendsCount} returned lends
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleToggleTrusted(
                        neighbor._id,
                        !neighbor.isTrustedLender,
                        neighbor.displayName
                      )
                    }
                    className={`btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium ${
                      neighbor.isTrustedLender
                        ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                        : "bg-[#0f766e] text-white hover:bg-[#115e59]"
                    } disabled:opacity-60`}
                  >
                    <SealCheck className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
                    {isBusy
                      ? "Updating..."
                      : neighbor.isTrustedLender
                        ? "Remove badge"
                        : "Mark Trusted Lender"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* All Neighborhood Loans */}
      <section aria-labelledby="admin-loans-heading" className="space-y-4">
        <div>
          <h3
            id="admin-loans-heading"
            className="text-base font-semibold text-slate-900"
          >
            All neighborhood loans
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            Complete audit view across lenders and borrowers, including recent
            n8n notification and reminder logs.
          </p>
        </div>

        {allLoans === undefined ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : allLoans.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No borrow requests have been created yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {allLoans.map((loan) => (
              <article
                key={loan._id}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      {loan.toolName}
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Lender: {loan.lender.displayName} · Borrower:{" "}
                      {loan.borrower.displayName}
                      {loan.borrower.maskedContact
                        ? ` (${loan.borrower.maskedContact})`
                        : ""}
                    </p>
                  </div>
                  <LoanStatusBadge
                    status={loan.status as LoanStatus}
                    isOverdue={loan.isOverdue}
                    daysOverdue={loan.daysOverdue}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>Dates: {formatDateRange(loan.startDate, loan.endDate)}</span>
                  <span>Reminders sent: {loan.reminderCount}</span>
                </div>

                <AutomationTimeline
                  events={loan.automationActivity as LoanAutomationItem[]}
                />
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Automation Health & Error Log */}
      <section aria-labelledby="admin-automation-heading" className="space-y-4">
        <div>
          <h3
            id="admin-automation-heading"
            className="text-base font-semibold text-slate-900"
          >
            Recent n8n automation and error log
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            Failed webhook deliveries and n8n error workflow reports appear here
            so automation failures are always visible.
          </p>
        </div>

        {automationFeed === undefined ? (
          <div className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white" />
        ) : automationFeed.events.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No automation events recorded yet. Create or update a borrow request
            to trigger the n8n notification workflow.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <ul className="divide-y divide-slate-200">
              {automationFeed.events.slice(0, 15).map((ev) => (
                <li
                  key={ev._id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="flex items-start gap-2.5">
                    {ev.status === "failed" ? (
                      <WarningCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                        weight="fill"
                        aria-hidden="true"
                      />
                    ) : ev.status === "delivered" || ev.status === "sent" ? (
                      <CheckCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#0f766e]"
                        weight="fill"
                        aria-hidden="true"
                      />
                    ) : (
                      <BellRinging
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                        weight="regular"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <p className="font-medium text-slate-900">{ev.summary}</p>
                      <p className="mt-0.5 font-mono text-xs text-slate-500">
                        {ev.eventType} · {ev.direction} · attempts:{" "}
                        {ev.attempts}
                      </p>
                      {ev.errorMessage ? (
                        <p className="mt-1 text-xs text-rose-700">
                          {ev.errorMessage}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-slate-500">
                    {formatRelativeTime(ev.updatedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
