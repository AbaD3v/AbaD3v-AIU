import assert from "node:assert/strict";
import { test } from "node:test";
import type { LearningFact } from "../app/admin/analytics-source";
import { tasks } from "../app/lib/sql/course";

test("learning facts follow the last student and task across short pages", async (context) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://analytics-test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { pathname: "/admin/", hash: "#overview" } },
  });
  const { loadLearningFacts } = await import("../app/admin/analytics-source");
  const { getSupabase } = await import("../app/lib/supabase/client");
  const legacy: LearningFact = {
    studentId: "10000000-0000-0000-0000-000000000001",
    taskId: "first-query",
    started: true,
    startedAt: null,
    solvedAt: null,
    lastActivityAt: null,
    attempts: 2,
  };
  const otherTask = { ...legacy, taskId: "premium-products" };
  const otherStudent = { ...legacy, studentId: "10000000-0000-0000-0000-000000000002" };
  const responses: { status: number; body: unknown }[] = [];
  const requests: unknown[] = [];
  context.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(input, "https://analytics-test.supabase.co/rest/v1/rpc/codeproof_admin_learning_facts");
    assert.equal(init.method, "POST");
    requests.push(JSON.parse(init.body as string));
    const response = responses.shift();
    assert.ok(response, "unexpected page request");
    return Response.json(response.body, { status: response.status });
  });

  const task_ids = tasks.map(({ id }) => id);
  const firstRequest = { task_ids, after_student_id: null, after_task_id: null };
  try {
    responses.push(
      { status: 200, body: [legacy, otherTask] },
      { status: 200, body: [otherStudent] },
      { status: 200, body: [] },
    );
    assert.deepEqual(await loadLearningFacts(), [legacy, otherTask, otherStudent]);
    assert.deepEqual(requests, [
      firstRequest,
      { task_ids, after_student_id: otherTask.studentId, after_task_id: otherTask.taskId },
      { task_ids, after_student_id: otherStudent.studentId, after_task_id: otherStudent.taskId },
    ]);

    responses.push({ status: 200, body: [] });
    assert.deepEqual(await loadLearningFacts(), []);
    assert.deepEqual(requests.at(-1), firstRequest);

    responses.push(
      { status: 200, body: [legacy] },
      { status: 403, body: { code: "42501", message: "Administrator access required" } },
    );
    await assert.rejects(loadLearningFacts(), /Не удалось загрузить данные об обучении/);
  } finally {
    await getSupabase().auth.stopAutoRefresh();
    Reflect.deleteProperty(globalThis, "window");
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }
});
