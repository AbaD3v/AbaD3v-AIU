import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { createSqlAssistant } from "./index.ts";

const CONFIG = {
  supabaseUrl: "https://example.supabase.co",
  publishableKey: "test-publishable-key",
  serviceKey: "test-service-key",
  groqApiKey: "test-groq-key",
  groqModel: "test-model",
};
const token = "header.payload.signature";
const accountId = "12345678-1234-1234-1234-123456789abc";
const schema = "products(id, price); orders(id, status)";
const task = { taskId: "premium-products", taskText: "Найдите дорогие товары.", schema };
const topic = { schema, topic: "Фильтрация", difficulty: "medium" };
const question = {
  prompt: "Как отобрать цены выше 100?",
  options: ["price > 100", "price < 100", "price = 100", "price >= 100"],
  correctIndex: 0,
  explanation: "Оператор > исключает границу.",
};
const exercise = {
  statement: "Выведите id дорогих товаров.",
  hints: ["Начните с SELECT.", "Используйте WHERE."],
  solutionSql: "SELECT id FROM products WHERE price > 100;",
  explanation: "WHERE отбирает строки по условию.",
};
const hint = { text: "Сравните операторы > и >=. Проверьте строку с ценой ровно 100." };
const ask = { mode: "ask", context: { ...task, sql: "", question: "С чего начать?" } };
const suggest = { mode: "suggest-question", context: {
  ...task, sql: "SELECT category, FROM products", feedback: "Ошибка синтаксиса рядом с FROM.",
} };
const suggested = { question: "Зачем нужна запятая перед FROM в моём запросе?" };

function groqJson(value, finishReason = "stop") {
  return Response.json({ choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(value) } }] });
}

function setup({
  role = "student",
  authenticated = true,
  anonymous = false,
  blocked = false,
  profile = true,
  rateLimited = false,
  authUnavailable = false,
  dbUnavailable = false,
  provider = () => groqJson(hint),
  config = CONFIG,
  providerTimeoutMs,
} = {}) {
  const calls = { auth: [], quota: [], groq: [] };
  const handle = createSqlAssistant(config, {
    providerTimeoutMs,
    fetcher: async (target, init) => {
      const url = new URL(target);
      const headers = new Headers(init.headers);
      if (url.pathname === "/auth/v1/user") {
        calls.auth.push(headers);
        if (authUnavailable) return Response.json({ message: "private details" }, { status: 500 });
        if (!authenticated) return Response.json({ message: "untrusted token details" }, { status: 401 });
        return Response.json({ id: accountId, role: "authenticated", is_anonymous: anonymous, user_metadata: { role: "admin" } });
      }
      if (url.pathname === "/rest/v1/rpc/codeproof_reserve_sql_assistant_request") {
        assert.equal(headers.get("apikey"), CONFIG.serviceKey);
        const request = JSON.parse(init.body);
        calls.quota.push(request);
        assert.equal(request.p_account_id, accountId);
        if (dbUnavailable) return Response.json({ message: "private details" }, { status: 500 });
        if (!profile || blocked || (request.p_admin_only && role !== "admin")) return Response.json({ status: "forbidden" });
        if (rateLimited) return Response.json({ status: "rate_limited", retry_after: 42 });
        return Response.json({ status: "allowed" });
      }
      assert.equal(url.href, "https://api.groq.com/openai/v1/chat/completions");
      assert.equal(headers.get("authorization"), "Bearer " + CONFIG.groqApiKey);
      calls.groq.push(JSON.parse(init.body));
      return await provider(init);
    },
  });
  return { calls, handle };
}

function post(value, bearer = token) {
  return new Request("http://localhost/sql-assistant", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: "Bearer " + bearer } : {}),
    },
    body: JSON.stringify(value),
  });
}

async function checkError(response, status, code) {
  assert.equal(response.status, status);
  const result = await response.json();
  assert.deepEqual(Object.keys(result), ["error"]);
  assert.equal(result.error.code, code);
  assert.ok(result.error.message);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
}

const review = { mode: "review-quiz", context: {
  taskId: task.taskId,
  mistakes: [{ question: question.prompt, given: question.options[3], correct: question.options[0] }],
} };
const quiz = { mode: "generate-quiz", context: { ...task, ...topic, count: 1 } };
const generateExercise = { mode: "generate-exercise", context: topic };

for (const [input, output, role] of [
  [{ mode: "explain-error", context: { ...task, sql: "SELECT price FROM products", feedback: "Не хватает столбца." } }, hint, "student"],
  [ask, hint, "student"],
  [suggest, suggested, "student"],
  [review, hint, "student"],
  [quiz, { questions: [question] }, "admin"],
  [generateExercise, exercise, "admin"],
]) {
  test(input.mode + " passes the verified account and returns just the requested data", async () => {
    const { handle, calls } = setup({ role, provider: () => groqJson({ ...output, ignored: "private model metadata" }) });
    const response = await handle(post({ ...input, context: { ...input.context, accountId: "untrusted", extra: "not forwarded" } }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: output });
    assert.equal(calls.auth[0].get("authorization"), "Bearer " + token);
    assert.equal(calls.auth[0].get("apikey"), CONFIG.publishableKey);
    assert.deepEqual(calls.quota, [{ p_account_id: accountId, p_admin_only: role === "admin" }]);
    assert.equal(calls.groq.length, 1);
    const request = calls.groq[0];
    assert.equal(request.model, CONFIG.groqModel);
    assert.equal(request.response_format.type, "json_object");
    assert.deepEqual(JSON.parse(request.messages[1].content), input.context);
    assert.equal(request.messages[0].role, "system");
    if (input.mode === "suggest-question") assert.match(request.messages[0].content, /"question"/);
    else if (role === "student") assert.match(request.messages[0].content, /следующим шагом/);
  });
}

test("active admins can also ask, without using the generation gate", async () => {
  const { handle, calls } = setup({ role: "admin" });
  assert.equal((await handle(post(ask))).status, 200);
  assert.equal(calls.quota[0].p_admin_only, false);
});

test("student workspace schema maps are validated and sent to the model as text", async () => {
  const { handle, calls } = setup();
  const schema = { goods: ["title", "price"], customers: ["id"] };
  const sql = "SELECT title FROM goods";
  for (const [mode, extra] of [
    ["ask", { question: "Как отфильтровать цену?" }],
    ["explain-error", { feedback: "Не хватает столбца price." }],
  ]) {
    const response = await handle(post({ mode, context: { ...task, schema, sql, ...extra } }));
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(calls.groq.at(-1).messages[1].content).schema, "goods (title, price)\ncustomers (id)");
  }
  const badSchema = { goods: ["title", "price;"] };
  await checkError(await handle(post({ ...ask, context: { ...ask.context, schema: badSchema } })), 400, "invalid_input");
  assert.equal(calls.groq.length, 2);
});

test("suggest-question accepts an empty SQL draft and requires one short question in Russian", async () => {
  const { handle, calls } = setup({ provider: () => groqJson(suggested) });
  const context = { ...task, schema: { goods: ["title", "price"] }, sql: "" };
  const response = await handle(post({ mode: "suggest-question", context }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: suggested });
  assert.deepEqual(JSON.parse(calls.groq[0].messages[1].content), { ...context, schema: "goods (title, price)" });

  for (const question of ["", "Вопрос без знака", "What should I do?", "Первый вопрос? Второй?", "Вопрос\nс переносом?", "я".repeat(160) + "?"]) {
    const { handle } = setup({ provider: () => groqJson({ question }) });
    await checkError(await handle(post(suggest)), 502, "invalid_provider_response");
  }
});

test("Supabase JS invoke unwraps the HTTP body and exposes errors to the client", async () => {
  const { handle } = setup();
  const client = createClient(CONFIG.supabaseUrl, CONFIG.publishableKey, {
    auth: { persistSession: false },
    global: { fetch: (url, init) => handle(new Request(url, init)) },
  });
  client.functions.setAuth(token);
  const result = await client.functions.invoke("sql-assistant", { body: ask });
  assert.equal(result.error, null);
  assert.deepEqual(result.data, { data: hint });
  const denied = await client.functions.invoke("sql-assistant", { body: quiz });
  await checkError(denied.error.context, 403, "forbidden");
});

test("rejects missing, invalid and anonymous sessions before reserving quota", async () => {
  const missing = setup();
  await checkError(await missing.handle(post(ask, "")), 401, "unauthorized");
  assert.equal(missing.calls.auth.length, 0);
  for (const options of [{ authenticated: false }, { anonymous: true }]) {
    const { handle, calls } = setup(options);
    await checkError(await handle(post(ask)), 401, "unauthorized");
    assert.equal(calls.quota.length, 0);
    assert.equal(calls.groq.length, 0);
  }
});

test("enforces roles, profile presence and current blocked state", async () => {
  for (const [input, options] of [
    [quiz, {}],
    [generateExercise, {}],
    [generateExercise, { role: "admin", blocked: true }],
    [ask, { blocked: true }],
    [ask, { profile: false }],
    [suggest, { blocked: true }],
  ]) {
    const { handle, calls } = setup(options);
    await checkError(await handle(post(input)), 403, "forbidden");
    assert.equal(calls.groq.length, 0);
  }
});

test("honors Retry-After and fails closed on Supabase outages", async () => {
  const limited = setup({ rateLimited: true });
  const response = await limited.handle(post(ask));
  assert.equal(response.headers.get("retry-after"), "42");
  await checkError(response, 429, "rate_limited");
  assert.equal(limited.calls.groq.length, 0);
  for (const options of [{ authUnavailable: true }, { dbUnavailable: true }]) {
    const { handle, calls } = setup(options);
    await checkError(await handle(post(ask)), 503, "service_unavailable");
    assert.equal(calls.groq.length, 0);
  }
});

test("checks preflight, methods, JSON, request size and invalid contexts", async () => {
  const { handle, calls } = setup();
  const preflight = await handle(new Request("http://localhost/sql-assistant", { method: "OPTIONS" }));
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/);
  await checkError(await handle(new Request("http://localhost/sql-assistant")), 405, "method_not_allowed");
  const raw = (body, contentType = "application/json") => new Request("http://localhost/sql-assistant", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": contentType }, body,
  });
  await checkError(await handle(raw("{}", "text/plain")), 415, "unsupported_media_type");
  await checkError(await handle(raw("{")), 400, "invalid_json");
  await checkError(await handle(raw("я".repeat(70_000))), 413, "body_too_large");
  for (const invalid of [
    { ...ask, mode: "unknown" },
    { ...ask, context: { ...ask.context, sql: 1 } },
    { ...ask, context: { ...ask.context, taskId: "!" } },
    { ...ask, context: { ...ask.context, taskText: "x".repeat(6001) } },
    { ...suggest, context: { ...suggest.context, feedback: "x".repeat(4001) } },
    { ...review, context: { ...review.context, mistakes: [] } },
    { ...review, context: { ...review.context, mistakes: [{ question: "x", given: 0, correct: "y" }] } },
    { ...quiz, context: { ...quiz.context, count: 10.5 } },
    { ...quiz, context: { ...quiz.context, count: 11 } },
    { ...generateExercise, context: { ...topic, schema: [] } },
    { ...generateExercise, context: { ...topic, difficulty: "expert" } },
  ]) {
    await checkError(await handle(post(invalid)), 400, "invalid_input");
  }
  assert.equal(calls.quota.length, 0);
  assert.equal(calls.groq.length, 0);
});

test("maps provider HTTP errors, network failures, timeouts and missing settings", async () => {
  for (const provider of [
    () => new Response("private provider details", { status: 429 }),
    () => { throw new TypeError("private network error"); },
  ]) {
    const { handle, calls } = setup({ provider });
    await checkError(await handle(post(ask)), 502, "provider_error");
    assert.equal(calls.groq.length, 1);
  }
  const { handle } = setup({
    providerTimeoutMs: 10,
    provider: ({ signal }) => new Promise((_, reject) => {
      const keepAlive = setTimeout(() => reject(new Error("test timeout")), 1000);
      signal.addEventListener("abort", () => { clearTimeout(keepAlive); reject(signal.reason); }, { once: true });
    }),
  });
  await checkError(await handle(post(ask)), 504, "provider_timeout");
  const missing = setup({ config: { ...CONFIG, groqModel: undefined } });
  await checkError(await missing.handle(post(ask)), 503, "service_unavailable");
  assert.equal(missing.calls.groq.length, 0);
});

test("rejects malformed, truncated and invalid model outputs", async () => {
  for (const [input, provider] of [
    [ask, () => new Response("not json")],
    [ask, () => Response.json({ choices: [{ finish_reason: "stop", message: { content: "not JSON" } }] })],
    [ask, () => groqJson(hint, "length")],
    [ask, () => groqJson({ text: "" })],
    [quiz, () => groqJson({ questions: [] })],
    [quiz, () => groqJson({ questions: [{ ...question, correctIndex: 4 }] })],
    [quiz, () => groqJson({ questions: [{ ...question, options: ["A", " A "] }] })],
    [generateExercise, () => groqJson({ ...exercise, hints: "не массив" })],
    [generateExercise, () => groqJson({ ...exercise, solutionSql: "SELECT 1; DELETE FROM products" })],
    [generateExercise, () => groqJson({ ...exercise, solutionSql: "WITH x AS (SELECT 1) DELETE FROM products" })],
  ]) {
    const { handle } = setup({ role: "admin", provider });
    await checkError(await handle(post(input)), 502, "invalid_provider_response");
  }
  const sql = "SELECT '; DELETE FROM products' AS label; -- valid comment";
  const { handle } = setup({ role: "admin", provider: () => groqJson({ ...exercise, solutionSql: sql }) });
  const response = await handle(post(generateExercise));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.solutionSql, sql);
});
