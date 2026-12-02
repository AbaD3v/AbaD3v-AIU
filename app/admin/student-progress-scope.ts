import { tasks, type Task } from "@/app/lib/sql/course";
import { isTaskStarted, type StudyState } from "@/app/lib/sql/progress";

export type StudentProgressFilter = "all" | "not-started" | "in-progress" | "completed";

export type StudentTaskScope = {
  moduleId: number | null;
  taskId: string;
  topic: string;
};

export const studentTopics = [...new Set(tasks.flatMap((task) => task.tags))]
  .sort((left, right) => left.localeCompare(right, "ru"));

export function getStudentScopeTasks({ moduleId, taskId, topic }: StudentTaskScope) {
  return tasks.filter((task) =>
    (moduleId === null || task.module === moduleId) &&
    (!taskId || task.id === taskId) &&
    (!topic || task.tags.includes(topic)),
  );
}

export function countSolvedTasks(study: StudyState, scope: Task[]) {
  return scope.filter((task) => study.progress[task.id]?.solvedAt).length;
}

export function getStudentScopeProgress(study: StudyState, scope: Task[]) {
  const solved = countSolvedTasks(study, scope);
  let status: Exclude<StudentProgressFilter, "all"> | null = null;

  if (scope.length > 0) {
    if (solved === scope.length) status = "completed";
    else if (scope.some((task) => isTaskStarted(study, task.id))) status = "in-progress";
    else status = "not-started";
  }

  return { solved, status };
}
