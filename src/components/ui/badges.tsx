"use client";

import {
  Broom,
  CheckCircle,
  Clock,
  CookingPot,
  Hammer,
  Plant,
  SealCheck,
  ShieldCheck,
  Tent,
  Toolbox,
  WarningCircle,
  Wrench,
  XCircle,
} from "@phosphor-icons/react";
import {
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITION_LABELS,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
} from "@/lib/format";

export function CategoryIcon({
  category,
  className = "h-4 w-4",
}: {
  category: ToolCategory;
  className?: string;
}) {
  switch (category) {
    case "power_tools":
      return <Wrench className={className} weight="regular" aria-hidden="true" />;
    case "hand_tools":
      return <Hammer className={className} weight="regular" aria-hidden="true" />;
    case "garden":
      return <Plant className={className} weight="regular" aria-hidden="true" />;
    case "kitchen":
      return <CookingPot className={className} weight="regular" aria-hidden="true" />;
    case "camping":
      return <Tent className={className} weight="regular" aria-hidden="true" />;
    case "cleaning":
      return <Broom className={className} weight="regular" aria-hidden="true" />;
    default:
      return <Toolbox className={className} weight="regular" aria-hidden="true" />;
  }
}

export function CategoryBadge({ category }: { category: ToolCategory }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
      <CategoryIcon category={category} className="h-3.5 w-3.5 text-slate-500" />
      {TOOL_CATEGORY_LABELS[category]}
    </span>
  );
}

export function ConditionBadge({ condition }: { condition: ToolCondition }) {
  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600">
      {TOOL_CONDITION_LABELS[condition]}
    </span>
  );
}

export function AvailabilityBadge({
  status,
}: {
  status: "available" | "on_loan";
}) {
  if (status === "available") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
        <CheckCircle className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
        Available
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
      <Clock className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
      On loan
    </span>
  );
}

export function LoanStatusBadge({
  status,
  isOverdue,
  daysOverdue,
}: {
  status: LoanStatus;
  isOverdue?: boolean;
  daysOverdue?: number;
}) {
  if (isOverdue) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-800">
        <WarningCircle className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
        Overdue{daysOverdue ? ` (${daysOverdue}d)` : ""}
      </span>
    );
  }

  switch (status) {
    case "pending":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-800">
          <Clock className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Pending review
        </span>
      );
    case "approved":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-[#f0fdfa] px-2.5 py-0.5 text-xs font-medium text-[#134e4a]">
          <CheckCircle className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
          Active loan
        </span>
      );
    case "returned":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
          <CheckCircle className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Returned
        </span>
      );
    case "declined":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-800">
          <XCircle className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Declined
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          <XCircle className="h-3.5 w-3.5" weight="regular" aria-hidden="true" />
          Cancelled
        </span>
      );
  }
}

export function TrustedLenderBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-[#f0fdfa] px-2 py-0.5 text-[11px] font-medium text-[#134e4a]">
      <SealCheck className="h-3.5 w-3.5 text-[#0f766e]" weight="fill" aria-hidden="true" />
      Trusted Lender
    </span>
  );
}

export function AdminRoleBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-900 px-2.5 py-0.5 text-[11px] font-medium text-white">
      <ShieldCheck className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
      Admin
    </span>
  );
}
