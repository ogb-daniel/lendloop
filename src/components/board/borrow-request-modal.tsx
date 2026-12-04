"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import {
  addDaysIsoDate,
  extractFriendlyError,
  todayLocalIsoDate,
} from "@/lib/format";

export interface BorrowTargetTool {
  _id: Id<"tools">;
  name: string;
  lenderName: string;
}

interface BorrowRequestModalProps {
  open: boolean;
  onClose: () => void;
  tool: BorrowTargetTool | null;
  onSuccess?: (message: string) => void;
}

function BorrowFormBody({
  tool,
  onClose,
  onSuccess,
}: {
  tool: BorrowTargetTool;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const createRequest = useMutation(api.loans.createRequest);
  const minDate = todayLocalIsoDate();

  const [startDate, setStartDate] = useState(minDate);
  const [endDate, setEndDate] = useState(addDaysIsoDate(minDate, 2));
  const [borrowerNote, setBorrowerNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (endDate < startDate) {
      setError("Return date must be on or after the pickup date.");
      return;
    }

    setSubmitting(true);
    try {
      await createRequest({
        toolId: tool._id,
        startDate,
        endDate,
        borrowerNote: borrowerNote.trim() || undefined,
      });
      onSuccess?.(`Borrow request sent to ${tool.lenderName}.`);
      onClose();
    } catch (err) {
      setError(extractFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="borrow-start-date"
            className="text-sm font-medium text-slate-800"
          >
            Pickup date
          </label>
          <input
            id="borrow-start-date"
            type="date"
            required
            min={minDate}
            value={startDate}
            onChange={(e) => {
              const next = e.target.value;
              setStartDate(next);
              if (endDate < next) {
                setEndDate(next);
              }
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="borrow-end-date"
            className="text-sm font-medium text-slate-800"
          >
            Return date
          </label>
          <input
            id="borrow-end-date"
            type="date"
            required
            min={startDate || minDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="borrow-note"
            className="text-sm font-medium text-slate-800"
          >
            Note for lender (optional)
          </label>
          <span className="font-mono text-xs text-slate-500">
            {borrowerNote.length}/300
          </span>
        </div>
        <textarea
          id="borrow-note"
          maxLength={300}
          rows={2}
          value={borrowerNote}
          onChange={(e) => setBorrowerNote(e.target.value)}
          placeholder="Preferred pickup window or quick project note."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
        />
        <p className="text-xs text-slate-600">
          Avoid sharing phone numbers or private door codes in request notes.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
        >
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="btn-tactile rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="btn-tactile whitespace-nowrap rounded-lg bg-[#0f766e] px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Sending request..." : "Send borrow request"}
        </button>
      </div>
    </form>
  );
}

export function BorrowRequestModal({
  open,
  onClose,
  tool,
  onSuccess,
}: BorrowRequestModalProps) {
  return (
    <Modal
      open={open && tool !== null}
      onClose={onClose}
      title={tool ? `Request "${tool.name}"` : "Request tool"}
      description={
        tool
          ? `Lender: ${tool.lenderName}. An automated n8n notification will let them know right away.`
          : undefined
      }
    >
      {open && tool ? (
        <BorrowFormBody
          key={String(tool._id)}
          tool={tool}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : null}
    </Modal>
  );
}
