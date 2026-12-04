"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
  extractFriendlyError,
  type ToolCategory,
  type ToolCondition,
} from "@/lib/format";

export interface EditableTool {
  _id: Id<"tools">;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

interface ToolFormModalProps {
  open: boolean;
  onClose: () => void;
  editingTool?: EditableTool | null;
  onSuccess?: (message: string) => void;
}

function ToolFormBody({
  editingTool,
  onClose,
  onSuccess,
}: {
  editingTool?: EditableTool | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);

  const [name, setName] = useState(editingTool?.name ?? "");
  const [category, setCategory] = useState<ToolCategory>(
    editingTool?.category ?? "power_tools"
  );
  const [condition, setCondition] = useState<ToolCondition>(
    editingTool?.condition ?? "good"
  );
  const [description, setDescription] = useState(
    editingTool?.description ?? ""
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 2) {
      setError("Please enter a tool name with at least 2 characters.");
      return;
    }
    if (trimmedDesc.length < 8) {
      setError("Please add a short description (at least 8 characters).");
      return;
    }

    setSubmitting(true);
    try {
      if (editingTool) {
        await updateTool({
          toolId: editingTool._id,
          name: trimmedName,
          category,
          condition,
          description: trimmedDesc,
        });
        onSuccess?.("Listing updated.");
      } else {
        await createTool({
          name: trimmedName,
          category,
          condition,
          description: trimmedDesc,
        });
        onSuccess?.("Tool listed on the neighborhood board.");
      }
      onClose();
    } catch (err) {
      setError(extractFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="tool-name"
          className="text-sm font-medium text-slate-800"
        >
          Tool name
        </label>
        <input
          id="tool-name"
          type="text"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 18V Brushless Cordless Drill"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
        />
        <p className="text-xs text-slate-600">
          Keep it specific so neighbors know the model or size.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="tool-category"
            className="text-sm font-medium text-slate-800"
          >
            Category
          </label>
          <select
            id="tool-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ToolCategory)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
          >
            {TOOL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {TOOL_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="tool-condition"
            className="text-sm font-medium text-slate-800"
          >
            Condition
          </label>
          <select
            id="tool-condition"
            value={condition}
            onChange={(e) => setCondition(e.target.value as ToolCondition)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
          >
            {TOOL_CONDITIONS.map((cond) => (
              <option key={cond} value={cond}>
                {TOOL_CONDITION_LABELS[cond]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="tool-description"
            className="text-sm font-medium text-slate-800"
          >
            Short description
          </label>
          <span className="font-mono text-xs text-slate-500">
            {description.length}/600
          </span>
        </div>
        <textarea
          id="tool-description"
          required
          minLength={8}
          maxLength={600}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Included accessories, batteries, or care instructions."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0f766e] focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20"
        />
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
          {submitting
            ? "Saving..."
            : editingTool
              ? "Save changes"
              : "Publish listing"}
        </button>
      </div>
    </form>
  );
}

export function ToolFormModal({
  open,
  onClose,
  editingTool,
  onSuccess,
}: ToolFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTool ? "Edit tool listing" : "List a tool to lend"}
      description={
        editingTool
          ? "Update details so neighbors know what to expect."
          : "Only tool name and category appear on the public page. Full notes are visible to signed-in neighbors."
      }
    >
      {open ? (
        <ToolFormBody
          key={editingTool ? String(editingTool._id) : "new-tool"}
          editingTool={editingTool}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : null}
    </Modal>
  );
}
