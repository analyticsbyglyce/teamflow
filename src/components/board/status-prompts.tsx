"use client";
import { useState } from "react";
import type { Task, TaskStatus } from "@/lib/types";
import { Button, Field, inputCls, Modal } from "../ui";
import type { PendingPrompt } from "./use-task-actions";

export function StatusPrompts({
  prompt,
  onCancel,
  onConfirm,
}: {
  prompt: PendingPrompt;
  onCancel: () => void;
  onConfirm: (task: Task, to: TaskStatus, note: string) => void;
}) {
  const [note, setNote] = useState("");
  if (!prompt) return null;
  const blocked = prompt.kind === "blocked";
  const to: TaskStatus = blocked ? "blocked" : prompt.to;
  const close = () => {
    setNote("");
    onCancel();
  };
  return (
    <Modal open onClose={close} title={blocked ? "What's blocking this task?" : "Reopen completed task"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          onConfirm(prompt.task, to, note.trim());
          setNote("");
        }}
      >
        <p className="text-sm text-slate-600">
          <span className="font-medium text-slate-900">{prompt.task.title}</span>
          {blocked
            ? " will be shown as blocked to management with this explanation."
            : " will be reopened. The original completion stays in the task history."}
        </p>
        <Field label={blocked ? "Blocker reason" : "Reason for reopening"}>
          <textarea rows={3} required className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!note.trim()}>{blocked ? "Mark blocked" : "Reopen"}</Button>
        </div>
      </form>
    </Modal>
  );
}
