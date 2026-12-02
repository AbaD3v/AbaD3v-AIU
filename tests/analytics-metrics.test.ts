import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateLearningAnalytics, type LearningAnalyticsFact } from "../app/admin/analytics-metrics";
import { modules, tasks } from "../app/lib/sql/course";

const now = new Date("2026-06-01T12:00:00.000Z");
const allTime = { days: null, moduleId: null, now } as const;
const first = "first-query";
const thirdModuleTask = "orders-and-customers";

function fact(
  studentId: string,
  taskId: string,
  fields: Partial<Omit<LearningAnalyticsFact, "studentId" | "taskId">> = {},
): LearningAnalyticsFact {
  return {
    started: true,
    startedAt: null,
    solvedAt: null,
    lastActivityAt: null,
    attempts: 0,
    ...fields,
    studentId,
    taskId,
  };
}

test("the rolling cohort uses the earliest dated course task before applying the module filter", () => {
  const facts = [
    fact("old-start", first, { startedAt: "2026-05-27T12:00:00Z" }),
    fact("old-start", thirdModuleTask, { startedAt: "2026-05-02T11:59:59.999Z" }),
    fact("lower-bound", first, { startedAt: "2026-05-10T12:00:00Z", solvedAt: "2026-05-11T12:00:00Z" }),
    fact("lower-bound", thirdModuleTask, { startedAt: "2026-05-02T12:00:00Z" }),
    fact("upper-bound", first, { startedAt: now.toISOString() }),
    fact("upper-bound", "unknown-task", { startedAt: "2025-01-01T00:00:00Z" }),
    fact("future-start", first, { startedAt: "2026-06-01T12:00:00.001Z" }),
    fact("legacy", first),
    fact("legacy-with-solve", first, { solvedAt: "2026-05-31T12:00:00Z" }),
    fact("ninety-day-boundary", first, { startedAt: "2026-03-03T12:00:00Z" }),
  ];

  const month = calculateLearningAnalytics(facts, { ...allTime, moduleId: 1, days: 30 });
  assert.equal(month.summary.started, 2);
  assert.equal(month.summary.solvedAny, 1);
  assert.deepEqual(month.modules.map((module) => module.moduleId), [1]);
  assert.deepEqual(month.tasks.map((task) => task.taskId), tasks.filter((task) => task.module === 1).map((task) => task.id));
  assert.equal(month.tasks[0].started, 2);
  assert.equal(month.tasks[0].solveRate, 1 / 2);

  const quarter = calculateLearningAnalytics(facts, { ...allTime, moduleId: 1, days: 90 });
  assert.equal(quarter.summary.started, 4);
  assert.equal(quarter.tasks[0].solveRate, 1 / 4);

  const legacyOnly = facts.filter((row) => row.studentId === "legacy");
  assert.deepEqual(calculateLearningAnalytics(legacyOnly, allTime).summary,
    { started: 1, solvedAny: 0, completed: 0, inactive: 0 });
  assert.equal(calculateLearningAnalytics(legacyOnly, { ...allTime, days: 30 }).summary.started, 0);
});

test("pauses use exactly seven elapsed days and the last activity across modules", () => {
  const facts = [
    fact("boundary-pause", thirdModuleTask, { startedAt: "2026-05-22T12:00:00Z" }),
    fact("boundary-pause", first, {
      startedAt: "2026-05-20T12:00:00Z",
      solvedAt: "2026-05-25T12:00:00Z",
      lastActivityAt: "2026-05-21T12:00:00Z",
    }),
    fact("still-active", first, { startedAt: "2026-05-20T12:00:00Z", lastActivityAt: "2026-05-24T12:00:00Z" }),
    fact("still-active", thirdModuleTask, { startedAt: "2026-05-25T12:00:00.001Z" }),
    fact("paused-elsewhere", first, { startedAt: "2026-05-20T12:00:00Z" }),
    fact("paused-elsewhere", thirdModuleTask, { startedAt: "2026-05-24T12:00:00Z" }),
  ];

  const report = calculateLearningAnalytics(facts, allTime);
  assert.deepEqual(report.summary, { started: 3, solvedAny: 1, completed: 0, inactive: 2 });
  assert.equal(report.tasks.find((task) => task.taskId === first)?.lastBeforePause, 1);
  assert.equal(report.tasks.find((task) => task.taskId === thirdModuleTask)?.lastBeforePause, 1);
  for (const moduleId of [1, 3]) {
    assert.equal(calculateLearningAnalytics(facts, { ...allTime, moduleId }).summary.inactive, 1);
  }
});

test("duplicate facts preserve the first start and solve and use stable course order on activity ties", () => {
  const facts = [
    fact("student", thirdModuleTask, { lastActivityAt: "2026-05-24T12:00:00Z" }),
    fact("student", first, {
      startedAt: "2026-05-17T12:00:00Z",
      solvedAt: "2026-05-22T12:00:00Z",
      lastActivityAt: "2026-05-24T12:00:00Z",
      attempts: 5,
    }),
    fact("student", first, {
      startedAt: "2026-05-15T12:00:00Z",
      solvedAt: "2026-05-19T12:00:00Z",
      lastActivityAt: "2026-05-23T12:00:00Z",
      attempts: 2,
    }),
  ];
  const report = calculateLearningAnalytics(facts, allTime);
  assert.deepEqual(report.summary, { started: 1, solvedAny: 1, completed: 0, inactive: 1 });
  assert.deepEqual(report.tasks[0], {
    taskId: first,
    started: 1,
    solved: 1,
    solveRate: 1,
    medianSolveHours: 96,
    timedSolves: 1,
    medianAttempts: 5,
    lastBeforePause: 1,
  });
  assert.equal(report.tasks.find((task) => task.taskId === thirdModuleTask)?.lastBeforePause, 0);
});

test("future event dates do not create solves or hide existing pauses", () => {
  const facts = [fact("student", first, {
    startedAt: "2026-05-20T12:00:00Z",
    solvedAt: "2026-06-01T12:00:00.001Z",
    lastActivityAt: "2026-06-01T12:00:00.001Z",
  })];
  const report = calculateLearningAnalytics(facts, allTime);
  assert.deepEqual(report.summary, { started: 1, solvedAny: 0, completed: 0, inactive: 1 });
  assert.equal(report.tasks[0].timedSolves, 0);
  assert.equal(report.tasks[0].lastBeforePause, 1);
});

test("completion uses all scoped tasks and only course completion rules out a pause", () => {
  const moduleTasks = tasks.filter((task) => task.module === 1);
  const finished = (studentId: string, courseTasks: typeof tasks) => courseTasks.map((task, index) =>
    fact(studentId, task.id, {
      startedAt: "2026-05-15T12:00:00Z",
      solvedAt: new Date(Date.parse("2026-05-16T12:00:00Z") + index * 3_600_000).toISOString(),
      attempts: 1,
    }));
  const facts = [
    ...finished("finished-course", [...tasks].reverse()),
    ...finished("finished-module", moduleTasks),
    fact("working-on-module", first, { startedAt: "2026-06-01T11:00:00Z" }),
  ];

  const report = calculateLearningAnalytics(facts, allTime);
  assert.deepEqual(calculateLearningAnalytics([...facts].reverse(), allTime), report);
  assert.deepEqual(report.summary, { started: 3, solvedAny: 2, completed: 1, inactive: 1 });
  assert.deepEqual(report.modules.map((module) => module.moduleId), modules.map((module) => module.id));
  assert.deepEqual(report.tasks.map((task) => task.taskId), tasks.map((task) => task.id));
  assert.deepEqual(report.modules[0], { moduleId: 1, started: 3, completed: 2, completionRate: 2 / 3 });

  const firstModule = calculateLearningAnalytics(facts, { ...allTime, moduleId: 1 });
  assert.deepEqual(firstModule.summary, { started: 3, solvedAny: 2, completed: 2, inactive: 1 });
  const otherModule = calculateLearningAnalytics(facts, { ...allTime, moduleId: 2 });
  assert.deepEqual(otherModule.summary, { started: 1, solvedAny: 1, completed: 1, inactive: 0 });
});

test("task medians use valid timed solves and attempts on solved tasks", () => {
  const startedAt = "2026-05-30T10:00:00Z";
  const facts = [
    fact("one-and-a-half-hours", first, { startedAt, solvedAt: "2026-05-30T11:30:00Z", attempts: 0 }),
    fact("five-hours", first, { startedAt, solvedAt: "2026-05-30T15:00:00Z", attempts: 5 }),
    fact("undated-start", first, { solvedAt: "2026-05-30T10:00:00Z", attempts: 3 }),
    fact("reversed-dates", first, { startedAt, solvedAt: "2026-05-30T09:00:00Z", attempts: 8 }),
    fact("negative-attempts", first, { solvedAt: "2026-05-30T10:00:00Z", attempts: -1 }),
    fact("fractional-attempts", first, { solvedAt: "2026-05-30T10:00:00Z", attempts: 1.5 }),
    fact("attempting", first, { startedAt, attempts: 100 }),
    fact("unsolved-task", thirdModuleTask, { startedAt, attempts: 2 }),
  ];
  const report = calculateLearningAnalytics(facts, allTime);

  assert.deepEqual(report.tasks[0], {
    taskId: first,
    started: 7,
    solved: 6,
    solveRate: 6 / 7,
    medianSolveHours: 3.25,
    timedSolves: 2,
    medianAttempts: 4,
    lastBeforePause: 0,
  });
  const unsolved = report.tasks.find((task) => task.taskId === thirdModuleTask);
  assert.equal(unsolved?.solveRate, 0);
  assert.equal(unsolved?.medianSolveHours, null);
  assert.equal(unsolved?.medianAttempts, null);
});

test("dates with offsets and without offsets are compared on the same UTC timeline", () => {
  const facts = [
    fact("valid", first, { startedAt: "2026-05-30T10:00:00", solvedAt: "2026-05-30T17:00:00+05:00" }),
    fact("invalid-date", first, { startedAt: "2026-04-31T10:00:00Z", solvedAt: "2026-05-02T10:00:00Z" }),
  ];
  const report = calculateLearningAnalytics(facts, { ...allTime, now: "2026-06-01T12:00:00" });
  assert.equal(report.tasks[0].solved, 2);
  assert.equal(report.tasks[0].timedSolves, 1);
  assert.equal(report.tasks[0].medianSolveHours, 2);
});

test("empty analytics includes all course rows with zero counts and unavailable rates", () => {
  const report = calculateLearningAnalytics([], allTime);
  assert.deepEqual(report.summary, { started: 0, solvedAny: 0, completed: 0, inactive: 0 });
  assert.deepEqual(report.modules, modules.map((module) => ({
    moduleId: module.id,
    started: 0,
    completed: 0,
    completionRate: null,
  })));
  assert.deepEqual(report.tasks, tasks.map((task) => ({
    taskId: task.id,
    started: 0,
    solved: 0,
    solveRate: null,
    medianSolveHours: null,
    timedSolves: 0,
    medianAttempts: null,
    lastBeforePause: 0,
  })));
  assert.deepEqual(calculateLearningAnalytics([fact("unstarted", first, { started: false })], allTime), report);
});
