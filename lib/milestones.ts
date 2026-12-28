// Shared by the Equity & Milestones page and its server actions (no server-only code in here).

export const PHASE_NAME_MAX = 80;
export const PHASE_DESC_MAX = 500;
export const TASK_TITLE_MAX = 140;

export type MsPhase = {
  id: string;
  position: number;
  name: string;
  description: string | null;
  due_date: string | null;
  confirmed_at: string | null;
  confirmed_by_name: string | null;
};

export type MsTask = {
  id: string;
  phase_id: string;
  position: number;
  title: string;
  due_date: string | null;
  done: boolean;
  done_at: string | null;
  done_by_name: string | null;
};

export type MsEquity = { phase_id: string; value: number; note: string | null; entered_by: string | null; entered_at: string };

export type PhaseState = "in_progress" | "waiting" | "completed";

export const STATE_LABEL: Record<PhaseState, string> = {
  in_progress: "In progress",
  waiting: "Waiting for equity",
  completed: "Completed",
};

/** Phases can be worked on at the same time, in any order. */
export function phaseState(phase: MsPhase, tasks: MsTask[], allPhasesInOrder: MsPhase[]): PhaseState {
  if (phase.confirmed_at) return "completed";
  return tasks.length > 0 && tasks.every((t) => t.done) ? "waiting" : "in_progress";
}

export function progressOf(tasks: MsTask[]): { done: number; total: number; pct: number } {
  const done = tasks.filter((t) => t.done).length;
  return { done, total: tasks.length, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
