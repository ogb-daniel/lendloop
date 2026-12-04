"use client";

import { UserButton, useUser } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  ArrowUUpLeft,
  CalendarBlank,
  Check,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  ShieldCheck,
  Toolbox,
  Trash,
  X,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { AdminPanel } from "@/components/board/admin-panel";
import {
  AutomationTimeline,
  type LoanAutomationItem,
} from "@/components/board/automation-timeline";
import {
  BorrowRequestModal,
  type BorrowTargetTool,
} from "@/components/board/borrow-request-modal";
import { ConfirmDialog } from "@/components/board/confirm-dialog";
import {
  ToolFormModal,
  type EditableTool,
} from "@/components/board/tool-form-modal";
import {
  AdminRoleBadge,
  AvailabilityBadge,
  CategoryBadge,
  ConditionBadge,
  LoanStatusBadge,
  TrustedLenderBadge,
} from "@/components/ui/badges";
import { BrandMark } from "@/components/ui/brand-mark";
import {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  extractFriendlyError,
  formatDateRange,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
} from "@/lib/format";

type BoardTab = "browse" | "my_listings" | "my_requests" | "incoming" | "admin";

interface NoticeState {
  message: string;
  tone: "success" | "error";
}

export function LendingBoard() {
  const { isLoaded: clerkLoaded, isSignedIn } = useUser();
  const syncCurrentUser = useMutation(api.users.syncCurrentUser);
  const currentUser = useQuery(api.users.getCurrentUser);

  const [synced, setSynced] = useState(false);
  const [activeTab, setActiveTab] = useState<BoardTab>("browse");
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | "all">(
    "all"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Modals
  const [toolModalOpen, setToolModalOpen] = useState(false);
  const [editingTool, setEditingTool] = useState<EditableTool | null>(null);
  const [borrowTarget, setBorrowTarget] = useState<BorrowTargetTool | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<{
    _id: Id<"tools">;
    name: string;
    isAdminRemoval: boolean;
  } | null>(null);

  const [busyLoanId, setBusyLoanId] = useState<string | null>(null);

  useEffect(() => {
    if (!clerkLoaded || !isSignedIn || synced) return;
    let cancelled = false;
    syncCurrentUser({})
      .then(() => {
        if (!cancelled) setSynced(true);
      })
      .catch(() => {
        // User profile sync will retry on next render or action
      });
    return () => {
      cancelled = true;
    };
  }, [clerkLoaded, isSignedIn, synced, syncCurrentUser]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function pushNotice(message: string, tone: "success" | "error" = "success") {
    setNotice({ message, tone });
  }

  const queryReady = Boolean(currentUser);

  const allTools = useQuery(
    api.tools.listAll,
    queryReady
      ? {
          category: selectedCategory === "all" ? undefined : selectedCategory,
        }
      : "skip"
  );
  const myListings = useQuery(
    api.tools.listMyListings,
    queryReady ? {} : "skip"
  );
  const myRequests = useQuery(
    api.loans.listMyRequests,
    queryReady ? {} : "skip"
  );
  const incomingRequests = useQuery(
    api.loans.listIncomingRequests,
    queryReady ? {} : "skip"
  );

  const removeTool = useMutation(api.tools.remove);
  const cancelRequest = useMutation(api.loans.cancelRequest);
  const approveRequest = useMutation(api.loans.approveRequest);
  const declineRequest = useMutation(api.loans.declineRequest);
  const markReturned = useMutation(api.loans.markReturned);

  const filteredTools = useMemo(() => {
    if (!allTools) return undefined;
    const term = searchQuery.trim().toLowerCase();
    if (!term) return allTools;
    return allTools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(term) ||
        tool.description.toLowerCase().includes(term) ||
        TOOL_CATEGORY_LABELS[tool.category as ToolCategory]
          .toLowerCase()
          .includes(term)
    );
  }, [allTools, searchQuery]);

  const pendingIncomingCount = useMemo(() => {
    if (!incomingRequests) return 0;
    return incomingRequests.filter((r) => r.status === "pending").length;
  }, [incomingRequests]);

  async function runLoanAction(
    loanId: Id<"loans">,
    action: () => Promise<unknown>,
    successMsg: string
  ) {
    setBusyLoanId(String(loanId));
    try {
      await action();
      pushNotice(successMsg, "success");
    } catch (err) {
      pushNotice(extractFriendlyError(err), "error");
    } finally {
      setBusyLoanId(null);
    }
  }

  const isAdmin = currentUser?.role === "admin";

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-canvas)]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <BrandMark href="/board" />
            {isAdmin ? <AdminRoleBadge /> : null}
            {currentUser?.isTrustedLender ? <TrustedLenderBadge /> : null}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setEditingTool(null);
                setToolModalOpen(true);
              }}
              className="btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0f766e] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#115e59]"
            >
              <Plus className="h-4 w-4" weight="bold" aria-hidden="true" />
              List a tool
            </button>
            <UserButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Inline Transient Feedback Banner */}
        {notice ? (
          <div
            role="status"
            className={`mb-6 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
              notice.tone === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            <span>{notice.message}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="rounded p-1 hover:bg-black/5"
            >
              <X className="h-4 w-4" weight="regular" />
            </button>
          </div>
        ) : null}

        {/* Workspace Header */}
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Neighborhood board
          </h1>
          <p className="text-sm text-slate-600">
            {currentUser
              ? `Signed in as ${currentUser.displayName}. Request tools, approve neighbor loans, and track automated reminders.`
              : "Syncing your neighbor profile..."}
          </p>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="Board views"
          className="mt-6 flex items-center gap-1 overflow-x-auto border-b border-slate-200"
        >
          {(
            [
              { id: "browse", label: "All tools" },
              {
                id: "my_listings",
                label: "My listings",
                count: myListings?.length,
              },
              {
                id: "my_requests",
                label: "My requests",
                count: myRequests?.length,
              },
              {
                id: "incoming",
                label: "Incoming requests",
                count: pendingIncomingCount > 0 ? pendingIncomingCount : undefined,
                highlight: pendingIncomingCount > 0,
              },
              ...(isAdmin
                ? [{ id: "admin" as const, label: "Admin", icon: true }]
                : []),
            ] as Array<{
              id: BoardTab;
              label: string;
              count?: number;
              highlight?: boolean;
              icon?: boolean;
            }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 ${
                  active
                    ? "border-[#0f766e] text-[#0f766e]"
                    : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                {tab.icon ? (
                  <ShieldCheck
                    className="h-4 w-4"
                    weight="regular"
                    aria-hidden="true"
                  />
                ) : null}
                <span>{tab.label}</span>
                {tab.count !== undefined ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      tab.highlight
                        ? "bg-[#0f766e] text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: Browse All Tools */}
        {activeTab === "browse" ? (
          <section className="mt-6 space-y-6" aria-label="Browse all tools">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("all")}
                  className={`btn-tactile rounded-full px-3 py-1.5 text-xs font-medium ${
                    selectedCategory === "all"
                      ? "bg-[#0f766e] text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  All categories
                </button>
                {TOOL_CATEGORIES.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`btn-tactile rounded-full px-3 py-1.5 text-xs font-medium ${
                      selectedCategory === category
                        ? "bg-[#0f766e] text-white"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {TOOL_CATEGORY_LABELS[category]}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-64">
                <label htmlFor="tool-search" className="sr-only">
                  Search tools
                </label>
                <MagnifyingGlass
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  weight="regular"
                  aria-hidden="true"
                />
                <input
                  id="tool-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tools..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
                />
              </div>
            </div>

            {filteredTools === undefined ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-48 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : filteredTools.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Toolbox className="h-5 w-5" weight="regular" aria-hidden="true" />
                </div>
                <h2 className="mt-4 text-base font-semibold text-slate-900">
                  No matching tools found
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Try another category filter or add a tool from your own shelf.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredTools.map((tool) => (
                  <article
                    key={tool._id}
                    className="card-hover flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CategoryBadge
                          category={tool.category as ToolCategory}
                        />
                        <AvailabilityBadge status={tool.availabilityStatus} />
                      </div>

                      <h2 className="mt-3 text-base font-semibold text-slate-900">
                        {tool.name}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                        {tool.description}
                      </p>
                    </div>

                    <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span>
                            Lent by{" "}
                            <strong className="font-medium text-slate-800">
                              {tool.isOwner ? "You" : tool.lender.displayName}
                            </strong>
                          </span>
                          {tool.lender.isTrustedLender ? (
                            <TrustedLenderBadge />
                          ) : null}
                        </div>
                        <ConditionBadge
                          condition={tool.condition as ToolCondition}
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        {tool.isOwner ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTool({
                                _id: tool._id,
                                name: tool.name,
                                category: tool.category as ToolCategory,
                                condition: tool.condition as ToolCondition,
                                description: tool.description,
                              });
                              setToolModalOpen(true);
                            }}
                            className="btn-tactile inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                          >
                            <PencilSimple
                              className="h-4 w-4"
                              weight="regular"
                              aria-hidden="true"
                            />
                            Edit listing
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setBorrowTarget({
                                _id: tool._id,
                                name: tool.name,
                                lenderName: tool.lender.displayName,
                              })
                            }
                            className="btn-tactile inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0f766e] px-3 py-2 text-sm font-medium text-white hover:bg-[#115e59]"
                          >
                            <CalendarBlank
                              className="h-4 w-4"
                              weight="regular"
                              aria-hidden="true"
                            />
                            Request to borrow
                          </button>
                        )}

                        {tool.canRemove && !tool.isOwner ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                _id: tool._id,
                                name: tool.name,
                                isAdminRemoval: true,
                              })
                            }
                            aria-label={`Admin remove ${tool.name}`}
                            title="Admin remove listing"
                            className="btn-tactile rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                          >
                            <Trash className="h-4 w-4" weight="regular" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 2: My Listings */}
        {activeTab === "my_listings" ? (
          <section className="mt-6 space-y-4" aria-label="My listings">
            {myListings === undefined ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : myListings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <h2 className="text-base font-semibold text-slate-900">
                  You have not listed any tools yet
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Share a drill, ladder, mixer, or camping stove with neighbors.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingTool(null);
                    setToolModalOpen(true);
                  }}
                  className="btn-tactile mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59]"
                >
                  <Plus className="h-4 w-4" weight="bold" aria-hidden="true" />
                  List your first tool
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {myListings.map((tool) => (
                  <article
                    key={tool._id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <CategoryBadge
                            category={tool.category as ToolCategory}
                          />
                          <ConditionBadge
                            condition={tool.condition as ToolCondition}
                          />
                        </div>
                        <AvailabilityBadge status={tool.availabilityStatus} />
                      </div>

                      <h2 className="mt-3 text-base font-semibold text-slate-900">
                        {tool.name}
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {tool.description}
                      </p>

                      {tool.pendingRequestCount > 0 ? (
                        <p className="mt-2.5 text-xs font-medium text-[#0f766e]">
                          {tool.pendingRequestCount} pending borrow request
                          {tool.pendingRequestCount === 1 ? "" : "s"} awaiting
                          your review
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTool({
                            _id: tool._id,
                            name: tool.name,
                            category: tool.category as ToolCategory,
                            condition: tool.condition as ToolCondition,
                            description: tool.description,
                          });
                          setToolModalOpen(true);
                        }}
                        className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <PencilSimple
                          className="h-4 w-4"
                          weight="regular"
                          aria-hidden="true"
                        />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            _id: tool._id,
                            name: tool.name,
                            isAdminRemoval: false,
                          })
                        }
                        className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100"
                      >
                        <Trash
                          className="h-4 w-4"
                          weight="regular"
                          aria-hidden="true"
                        />
                        Remove
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 3: My Requests */}
        {activeTab === "my_requests" ? (
          <section className="mt-6 space-y-4" aria-label="My borrow requests">
            {myRequests === undefined ? (
              <div className="space-y-3">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : myRequests.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <h2 className="text-base font-semibold text-slate-900">
                  No borrow requests yet
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Browse available neighborhood tools to request a date range.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {myRequests.map((loan) => {
                  const isBusy = busyLoanId === String(loan._id);
                  return (
                    <article
                      key={loan._id}
                      className="rounded-xl border border-slate-200 bg-white p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-semibold text-slate-900">
                            {loan.toolName}
                          </h2>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span>Lender: {loan.lender.displayName}</span>
                            {loan.lender.isTrustedLender ? (
                              <TrustedLenderBadge />
                            ) : null}
                          </div>
                        </div>
                        <LoanStatusBadge
                          status={loan.status as LoanStatus}
                          isOverdue={loan.isOverdue}
                          daysOverdue={loan.daysOverdue}
                        />
                      </div>

                      <p className="mt-3 text-sm text-slate-700">
                        Dates:{" "}
                        <span className="font-medium text-slate-900">
                          {formatDateRange(loan.startDate, loan.endDate)}
                        </span>
                      </p>

                      {loan.borrowerNote ? (
                        <p className="mt-1.5 text-xs text-slate-600">
                          Your note: {loan.borrowerNote}
                        </p>
                      ) : null}

                      {loan.decisionNote ? (
                        <p className="mt-1.5 text-xs text-slate-700">
                          Lender note: {loan.decisionNote}
                        </p>
                      ) : null}

                      <AutomationTimeline
                        events={loan.automationActivity as LoanAutomationItem[]}
                      />

                      {loan.status === "pending" ? (
                        <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runLoanAction(
                                loan._id,
                                () => cancelRequest({ loanId: loan._id }),
                                "Borrow request cancelled."
                              )
                            }
                            className="btn-tactile rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                          >
                            {isBusy ? "Cancelling..." : "Cancel request"}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 4: Incoming Requests */}
        {activeTab === "incoming" ? (
          <section className="mt-6 space-y-4" aria-label="Incoming requests">
            {incomingRequests === undefined ? (
              <div className="space-y-3">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : incomingRequests.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <h2 className="text-base font-semibold text-slate-900">
                  No incoming requests yet
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  When neighbors request to borrow one of your tools, you can
                  approve, decline, and mark returns here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {incomingRequests.map((loan) => {
                  const isBusy = busyLoanId === String(loan._id);
                  return (
                    <article
                      key={loan._id}
                      className="rounded-xl border border-slate-200 bg-white p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-semibold text-slate-900">
                            {loan.toolName}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-600">
                            Requested by{" "}
                            <strong className="font-medium text-slate-800">
                              {loan.borrower.displayName}
                            </strong>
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

                      <p className="mt-3 text-sm text-slate-700">
                        Dates:{" "}
                        <span className="font-medium text-slate-900">
                          {formatDateRange(loan.startDate, loan.endDate)}
                        </span>
                      </p>

                      {loan.borrowerNote ? (
                        <p className="mt-1.5 text-xs text-slate-600">
                          Borrower note: {loan.borrowerNote}
                        </p>
                      ) : null}

                      <AutomationTimeline
                        events={loan.automationActivity as LoanAutomationItem[]}
                      />

                      {loan.status === "pending" ? (
                        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runLoanAction(
                                loan._id,
                                () => declineRequest({ loanId: loan._id }),
                                "Borrow request declined."
                              )
                            }
                            className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                          >
                            <X className="h-3.5 w-3.5" weight="bold" aria-hidden="true" />
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runLoanAction(
                                loan._id,
                                () => approveRequest({ loanId: loan._id }),
                                "Borrow request approved. Notification queued via n8n."
                              )
                            }
                            className="btn-tactile inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" weight="bold" aria-hidden="true" />
                            Approve
                          </button>
                        </div>
                      ) : null}

                      {loan.status === "approved" ? (
                        <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runLoanAction(
                                loan._id,
                                () => markReturned({ loanId: loan._id }),
                                "Loan marked as returned. Tool is available again."
                              )
                            }
                            className="btn-tactile inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-60"
                          >
                            <ArrowUUpLeft
                              className="h-3.5 w-3.5"
                              weight="bold"
                              aria-hidden="true"
                            />
                            {isBusy ? "Updating..." : "Mark as returned"}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 5: Admin Panel (server-verified role === "admin") */}
        {activeTab === "admin" && isAdmin ? (
          <section className="mt-6" aria-label="Administrator panel">
            <AdminPanel onNotice={pushNotice} />
          </section>
        ) : null}
      </main>

      {/* Modals */}
      <ToolFormModal
        open={toolModalOpen}
        onClose={() => {
          setToolModalOpen(false);
          setEditingTool(null);
        }}
        editingTool={editingTool}
        onSuccess={(msg) => pushNotice(msg, "success")}
      />

      <BorrowRequestModal
        open={borrowTarget !== null}
        onClose={() => setBorrowTarget(null)}
        tool={borrowTarget}
        onSuccess={(msg) => pushNotice(msg, "success")}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={
          deleteTarget?.isAdminRemoval
            ? "Remove listing as admin"
            : "Remove tool listing"
        }
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from the neighborhood board? Any pending requests on it will be cancelled.`
            : ""
        }
        confirmLabel="Remove listing"
        destructive
        showReasonInput={Boolean(deleteTarget?.isAdminRemoval)}
        reasonLabel="Removal reason (logged for audit)"
        onConfirm={async (reason) => {
          if (!deleteTarget) return;
          await removeTool({ toolId: deleteTarget._id, reason });
          pushNotice(`Removed "${deleteTarget.name}".`, "success");
        }}
      />
    </div>
  );
}
