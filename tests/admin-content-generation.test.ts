import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultTrainingDatabase } from "../app/lib/sql/training-database";

test("admin generation sends the active schema and unwraps both Supabase response formats", async (t) => {
  const requests: unknown[] = [];
  let response: unknown;
  let status = 200;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, "https://generation-test.supabase.co/functions/v1/sql-assistant");
    assert.equal(request.method, "POST");
    requests.push(await request.json());
    return Response.json(response, { status });
  });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://generation-test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: Object.assign(new EventTarget(), { location: new URL("http://localhost/admin/") }),
  });
  const { generateExercise, generateQuiz, getAdminGenerationSchema } =
    await import("../app/lib/sql/admin-content-generation");
  const { getSupabase } = await import("../app/lib/supabase/client");
  const { auth } = getSupabase();

  try {
    const schema = getAdminGenerationSchema({
      ...defaultTrainingDatabase,
      names: { products: "inventory", id: "record_id", price: "amount" },
    });
    assert.match(schema, /^inventory \(record_id INTEGER PRIMARY KEY, [^\n]+amount REAL/m);
    assert.match(schema, /product_id INTEGER → inventory\.record_id/);
    assert.doesNotMatch(schema, /\bproducts\b|\bprice\b/);

    const exerciseContext = { schema, topic: "Агрегация", difficulty: "medium" } as const;
    const quizContext = { ...exerciseContext, taskId: "first-query", taskText: "Выведите цену", count: 2 };
    const question = {
      prompt: "Как вывести цену?",
      options: ["SELECT amount FROM inventory", "SELECT record_id FROM inventory"],
      correctIndex: 0,
      explanation: "Цена находится в amount.",
    };
    response = { data: { questions: [{ ...question, id: "server-id" }] } };
    assert.deepEqual(await generateQuiz(quizContext), [question]);
    assert.deepEqual(requests.at(-1), { mode: "generate-quiz", context: quizContext });

    const exercise = {
      statement: "Найдите среднюю цену.",
      hints: ["Используйте AVG.\nПроверьте имя столбца.", "Проверьте таблицу inventory."],
      solutionSql: "SELECT AVG(amount) FROM inventory;",
      explanation: "AVG вычисляет среднее.",
    };
    response = { data: exercise };
    assert.deepEqual(await generateExercise(exerciseContext), exercise);
    assert.deepEqual(requests.at(-1), { mode: "generate-exercise", context: exerciseContext });

    response = { data: { questions: [{ ...question, correctIndex: 2 }] } };
    await assert.rejects(generateQuiz(quizContext), /некорректные вопросы/);
    response = { data: { ...exercise, hints: [1] } };
    await assert.rejects(generateExercise(exerciseContext), /некорректное упражнение/);
    response = { questions: [question] };
    await assert.rejects(generateQuiz(quizContext), /некорректный ответ/);
    status = 503;
    await assert.rejects(generateExercise(exerciseContext), /Не удалось выполнить генерацию/);
    status = 429;
    await assert.rejects(generateQuiz(quizContext), /Лимит запросов/);
    status = 403;
    await assert.rejects(generateQuiz(quizContext), /доступ администратора/);
    status = 400;
    await assert.rejects(generateExercise(exerciseContext), /Проверьте поля/);
    status = 200;
    response = { data: exercise };
    assert.deepEqual(await generateExercise(exerciseContext), exercise);
  } finally {
    await auth.stopAutoRefresh();
    Reflect.deleteProperty(globalThis, "window");
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }
});
