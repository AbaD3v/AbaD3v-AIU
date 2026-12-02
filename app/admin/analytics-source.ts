import { tasks } from "../lib/sql/course";
import { getSupabase } from "../lib/supabase/client";

export type LearningFact = {
  studentId: string;
  taskId: string;
  started: boolean;
  startedAt: string | null;
  solvedAt: string | null;
  lastActivityAt: string | null;
  attempts: number;
};

const taskIds = tasks.map(({ id }) => id);

export async function loadLearningFacts(): Promise<LearningFact[]> {
  const supabase = getSupabase();
  const facts: LearningFact[] = [];
  let cursor: LearningFact | undefined;

  for (;;) {
    const { data, error } = await supabase.rpc("codeproof_admin_learning_facts", {
      task_ids: taskIds,
      after_student_id: cursor?.studentId ?? null,
      after_task_id: cursor?.taskId ?? null,
    }).overrideTypes<LearningFact[], { merge: false }>();
    if (error || !Array.isArray(data)) {
      throw new Error("Не удалось загрузить данные об обучении.", { cause: error });
    }
    // PostgREST can cap a page below the database function's limit.
    if (!data.length) return facts;

    facts.push(...data);
    cursor = data[data.length - 1];
  }
}
