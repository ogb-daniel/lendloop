"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  showReasonInput?: boolean;
  reasonLabel?: string;
  onConfirm: (reason?: string) => Promise<void>;
}

function ConfirmDialogBody({
  onClose,
  confirmLabel,
  destructive,
  showReasonInput,
  reasonLabel,
  onConfirm,
}: Omit<ConfirmDialogProps, "open" | "title" | "description">) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim() || undefined);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not complete this action."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {showReasonInput ? (
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="confirm-reason"
            className="text-sm font-medium text-slate-800"
          >
            {reasonLabel}
          </label>
          <input
            id="confirm-reason"
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Recorded in the admin audit log."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
          />
        </div>
      ) : null}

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
          disabled={busy}
          className="btn-tactile rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy}
          className={`btn-tactile whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60 ${
            destructive
              ? "bg-rose-700 hover:bg-rose-800"
              : "bg-[#0f766e] hover:bg-[#115e59]"
          }`}
        >
          {busy ? "Working..." : confirmLabel}
        </button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  destructive = false,
  showReasonInput = false,
  reasonLabel = "Reason (optional)",
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      {open ? (
        <ConfirmDialogBody
          key={`${title}:${description}`}
          onClose={onClose}
          confirmLabel={confirmLabel}
          destructive={destructive}
          showReasonInput={showReasonInput}
          reasonLabel={reasonLabel}
          onConfirm={onConfirm}
        />
      ) : null}
    </Modal>
  );
}
