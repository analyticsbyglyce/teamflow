"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserClient } from "@/lib/supabase/client";
import { isManagement, type Task, type TaskStatus } from "@/lib/types";
import { useApp } from "../app-context";
import { useToast } from "../toast";

export type PendingPrompt =
  | { kind: "blocked"; task: Task }
  | { kind: "reopen"; task: Task; to: TaskStatus }
  | null;

/**
 * Local task state with optimistic status changes, server confirmation via RPC
 * and rollback on failure. Prompts for a blocker reason / reopen reason first.
 */
export function useTaskActions(initial: Task[]) {
  const [tasks, setTasks] = useState(initial);
  const [prompt, setPrompt] = useState<PendingPrompt>(null);
  const { me } = useApp();
  const toast = useToast();
  const router = useRouter();
  const applyRef = useRef<((t: Task, to: TaskStatus, note: string | null, silent?: boolean) => Promise<boolean>) | null>(null);

  // server data changed (realtime refresh or navigation): take it as the truth
  const [source, setSource] = useState(initial);
  if (source !== initial) {
    setSource(initial);
    setTasks(initial);
  }

  const apply = useCallback(
    async (task: Task, to: TaskStatus, note: string | null, silent = false) => {
      const before = tasks.find((t) => t.id === task.id) ?? task;
      const nowIso = new Date().toISOString();
      setTasks((all) =>
        all.map((t) =>
          t.id === task.id
            ? {
                ...t,
                status: to,
                blocker_reason: to === "blocked" ? note : null,
                completed_at: to === "completed" ? nowIso : null,
                first_started_at: to === "in_progress" ? (t.first_started_at ?? nowIso) : t.first_started_at,
              }
            : t,
        ),
      );
      const { data, error } = await getBrowserClient().rpc("set_task_status", {
        p_task: task.id,
        p_status: to,
        p_note: note,
      });
      if (error) {
        setTasks((all) => all.map((t) => (t.id === task.id ? before : t)));
        toast({ kind: "error", message: error.message });
        return false;
      }
      setTasks((all) => all.map((t) => (t.id === task.id ? (data as Task) : t)));
      if (!silent && to === "completed") {
        toast({
          kind: "success",
          message: `Completed "${task.title}"`,
          action: { label: "Undo", run: () => void applyRef.current?.(data as Task, before.status === "completed" ? "not_started" : before.status, "Undo", true).then(() => router.refresh()) },
        });
      }
      router.refresh();
      return true;
    },
    [tasks, toast, router],
  );

  useEffect(() => {
    applyRef.current = apply;
  }, [apply]);

  const move = useCallback(
    (task: Task, to: TaskStatus) => {
      if (task.status === to) return;
      if (to === "blocked") return setPrompt({ kind: "blocked", task });
      if (task.status === "completed" && isManagement(me.role)) return setPrompt({ kind: "reopen", task, to });
      void apply(task, to, null);
    },
    [apply, me.role],
  );

  return { tasks, setTasks, move, apply, prompt, setPrompt };
}
