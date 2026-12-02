import { modules, tasks, type Task } from "@/app/lib/sql/course";

export type LearningAnalyticsFact = {
  studentId: string;
  taskId: string;
  started: boolean;
  startedAt: string | null;
  solvedAt: string | null;
  lastActivityAt: string | null;
  attempts: number;
};

export type LearningAnalyticsOptions = {
  days: 30 | 90 | null;
  moduleId: number | null;
  now: Date | string | number;
};

type TaskFact = {
  started: boolean;
  startedAt: number | null;
  solvedAt: number | null;
  lastActivityAt: number | null;
  attempts: number | null;
};

type StudentFacts = Map<string, TaskFact>;

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const courseTaskIds = new Set(tasks.map(({ id }) => id));
const isoDate = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i;

function parseTimestamp(value: string) {
  const match = isoDate.exec(value.trim());
  if (!match) return NaN;
  const [, date, time, offset = "Z"] = match;
  const midnight = new Date(`${date}T00:00:00Z`);
  // Date.parse can roll impossible dates into the next month.
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return NaN;
  return time ? Date.parse(`${date}T${time}${offset}`) : midnight.getTime();
}

function knownDate(value: string | null, now: number) {
  const timestamp = value === null ? NaN : parseTimestamp(value);
  return Number.isFinite(timestamp) && timestamp <= now ? timestamp : null;
}

function earlier(a: number | null, b: number | null) {
  return a === null ? b : b === null ? a : Math.min(a, b);
}

function later(a: number | null, b: number | null) {
  return a === null ? b : b === null ? a : Math.max(a, b);
}

function collectStudents(facts: readonly LearningAnalyticsFact[], now: number) {
  const students = new Map<string, StudentFacts>();
  for (const fact of facts) {
    if (!courseTaskIds.has(fact.taskId)) continue;
    let byTask = students.get(fact.studentId);
    if (!byTask) {
      byTask = new Map();
      students.set(fact.studentId, byTask);
    }

    const previous = byTask.get(fact.taskId);
    const startedAt = knownDate(fact.startedAt, now);
    const solvedAt = knownDate(fact.solvedAt, now);
    const lastActivityAt = later(knownDate(fact.lastActivityAt, now), later(startedAt, solvedAt));
    const attempts = Number.isSafeInteger(fact.attempts) && fact.attempts >= 0 ? fact.attempts : null;

    // Combine repeated observations of a student's task without summing cumulative checks.
    byTask.set(fact.taskId, {
      started: previous?.started === true || fact.started || lastActivityAt !== null || (attempts ?? 0) > 0,
      startedAt: earlier(previous?.startedAt ?? null, startedAt),
      solvedAt: earlier(previous?.solvedAt ?? null, solvedAt),
      lastActivityAt: later(previous?.lastActivityAt ?? null, lastActivityAt),
      attempts: later(previous?.attempts ?? null, attempts),
    });
  }
  return [...students.values()];
}

function firstStart(student: StudentFacts) {
  let first: number | null = null;
  for (const { startedAt } of student.values()) first = earlier(first, startedAt);
  return first;
}

function summarize(students: StudentFacts[], scope: Task[]) {
  let started = 0;
  let solvedAny = 0;
  let completed = 0;
  for (const student of students) {
    let startedTasks = 0;
    let solvedTasks = 0;
    for (const { id } of scope) {
      const fact = student.get(id);
      if (!fact) continue;
      if (fact.started) startedTasks++;
      if (fact.solvedAt !== null) solvedTasks++;
    }
    if (startedTasks > 0) started++;
    if (solvedTasks > 0) {
      solvedAny++;
      if (solvedTasks === scope.length) completed++;
    }
  }
  return { started, solvedAny, completed };
}

function countPauses(students: StudentFacts[], now: number) {
  const pauses = new Map<string, number>();
  for (const student of students) {
    let solved = 0;
    let last: { taskId: string; at: number } | null = null;
    for (const { id } of tasks) {
      const fact = student.get(id);
      if (!fact) continue;
      if (fact.solvedAt !== null) solved++;
      // In a timestamp tie, the first task in course order wins.
      if (fact.lastActivityAt !== null && (!last || fact.lastActivityAt > last.at)) {
        last = { taskId: id, at: fact.lastActivityAt };
      }
    }
    if (solved < tasks.length && last && now - last.at >= 7 * day) {
      pauses.set(last.taskId, (pauses.get(last.taskId) ?? 0) + 1);
    }
  }
  return pauses;
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

function rate(numerator: number, started: number) {
  return started > 0 ? numerator / started : null;
}

function measureTask(students: StudentFacts[], taskId: string, lastBeforePause: number) {
  let started = 0;
  let solved = 0;
  const solveHours: number[] = [];
  const attemptCounts: number[] = [];

  for (const student of students) {
    const fact = student.get(taskId);
    if (!fact) continue;
    if (fact.started) started++;
    if (fact.solvedAt === null) continue;
    solved++;
    if (fact.startedAt !== null && fact.startedAt <= fact.solvedAt) {
      solveHours.push((fact.solvedAt - fact.startedAt) / hour);
    }
    if (fact.attempts !== null) attemptCounts.push(fact.attempts);
  }

  return {
    taskId,
    started,
    solved,
    solveRate: rate(solved, started),
    medianSolveHours: median(solveHours),
    timedSolves: solveHours.length,
    medianAttempts: median(attemptCounts),
    lastBeforePause,
  };
}

/** A dated cohort uses the first known course start. A null period includes undated starts. */
export function calculateLearningAnalytics(
  facts: readonly LearningAnalyticsFact[],
  { days, moduleId, now }: LearningAnalyticsOptions,
) {
  const nowTime = now instanceof Date ? now.getTime() : typeof now === "number" ? now : parseTimestamp(now);
  if (!Number.isFinite(nowTime)) throw new RangeError("now must be a valid date");

  const students = collectStudents(facts, nowTime);
  const cutoff = days === null ? null : nowTime - days * day;
  const cohort = cutoff === null ? students : students.filter((student) => {
    const first = firstStart(student);
    return first !== null && first >= cutoff;
  });
  const scope = tasks.filter((task) => moduleId === null || task.module === moduleId);
  const pauses = countPauses(cohort, nowTime);
  const taskMetrics = scope.map(({ id }) => measureTask(cohort, id, pauses.get(id) ?? 0));

  return {
    summary: {
      ...summarize(cohort, scope),
      inactive: taskMetrics.reduce((total, { lastBeforePause }) => total + lastBeforePause, 0),
    },
    modules: modules.filter(({ id }) => moduleId === null || id === moduleId).map(({ id }) => {
      const { started, completed } = summarize(cohort, scope.filter((task) => task.module === id));
      return { moduleId: id, started, completed, completionRate: rate(completed, started) };
    }),
    tasks: taskMetrics,
  };
}
