import assert from "node:assert/strict";
import { test } from "node:test";
import { getStudentScopeProgress, getStudentScopeTasks, studentTopics } from "../app/admin/student-progress-scope";
import { tasks } from "../app/lib/sql/course";
import { emptyProgress, emptyStudy } from "../app/lib/sql/progress";

const allPractice = { moduleId: null, taskId: "", topic: "" };

test("student scope intersects the module, task and exact SQL topic", () => {
  assert.deepEqual(getStudentScopeTasks(allPractice), tasks);
  assert.deepEqual(new Set(studentTopics), new Set(tasks.flatMap((task) => task.tags)));

  const joins = getStudentScopeTasks({ ...allPractice, topic: "JOIN" });
  assert.deepEqual(joins.map((task) => task.id), ["orders-and-customers", "product-revenue", "top-customers"]);
  assert.deepEqual(getStudentScopeTasks({ ...allPractice, moduleId: 4, topic: "JOIN" }), [joins[1]]);
  assert.deepEqual(getStudentScopeTasks({ moduleId: 4, taskId: "product-revenue", topic: "JOIN" }), [joins[1]]);
  assert.deepEqual(getStudentScopeTasks({ moduleId: 4, taskId: "repeat-customers", topic: "JOIN" }), []);
});

test("student scope counts legacy solves and requires all scoped tasks for completion", () => {
  const scope = getStudentScopeTasks({ ...allPractice, moduleId: 1, topic: "WHERE" });
  const solved = { ...emptyProgress, solvedAt: "2026-12-01T00:00:00.000Z" };
  const partial = { ...emptyStudy, progress: { "premium-products": solved } };

  assert.deepEqual(getStudentScopeProgress(emptyStudy, scope), { solved: 0, status: "not-started" });
  assert.deepEqual(getStudentScopeProgress(partial, scope), { solved: 1, status: "in-progress" });
  assert.deepEqual(getStudentScopeProgress({
    ...partial, progress: { ...partial.progress, "out-of-stock": solved },
  }, scope), { solved: 2, status: "completed" });
  assert.deepEqual(getStudentScopeProgress(partial, []), { solved: 0, status: null });
});

test("draft activity counts only inside the selected student scope", () => {
  const study = { ...emptyStudy, drafts: { "first-query": "SELECT 1;" } };
  const first = getStudentScopeTasks({ ...allPractice, moduleId: 1, taskId: "first-query" });
  const other = getStudentScopeTasks({ ...allPractice, moduleId: 2 });

  assert.deepEqual(getStudentScopeProgress(study, first), { solved: 0, status: "in-progress" });
  assert.deepEqual(getStudentScopeProgress(study, other), { solved: 0, status: "not-started" });
});
