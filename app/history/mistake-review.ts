import { getTask } from "@/app/lib/sql/course";
import type { HistoryEntry, StudyState } from "@/app/lib/sql/progress";

export function getMistakeReviewEntries({ history, progress }: Pick<StudyState, "history" | "progress">): HistoryEntry[] {
  const checks = history.filter((entry) => entry.action === "check");
  // Stable sorting keeps the newest-first storage order for equal timestamps.
  checks.sort((first, second) => Date.parse(second.date) - Date.parse(first.date));

  const seenTasks = new Set<string>();
  const mistakes: HistoryEntry[] = [];

  for (const entry of checks) {
    const { taskId } = entry;
    if (seenTasks.has(taskId)) continue;
    seenTasks.add(taskId);

    if (!entry.success && !progress[taskId]?.solvedAt && getTask(taskId)) {
      mistakes.push(entry);
    }
  }

  return mistakes;
}
