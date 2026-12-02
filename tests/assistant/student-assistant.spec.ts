import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { emptyProgress, emptyStudy } from "../../app/lib/sql/progress";
import {
  MAX_ASSISTANT_FEEDBACK_LENGTH, MAX_ASSISTANT_QUESTION_LENGTH, MAX_ASSISTANT_TASK_TEXT_LENGTH,
  MAX_QUIZ_REVIEW_ITEM_LENGTH, QUIZ_REVIEW_FOCUS_COUNT,
} from "../../supabase/functions/_shared/sql-assistant-limits.mjs";

const api = "http://127.0.0.1:54321";
const assistantUrl = `${api}/functions/v1/sql-assistant`;
const studentId = "a84ba409-9052-4675-81b9-e34508cdbccb";
const taskId = "first-query";
const taskPath = "/practice/first-query/";
const questions = [
  { id: "sort", prompt: "Что задаёт порядок строк?", options: ["ORDER BY", "WHERE"], correctIndex: 0, explanation: "" },
  { id: "null", prompt: "Как найти отсутствующее значение?", options: ["IS NULL", "= NULL"], correctIndex: 0, explanation: "" },
];

async function mockCourse(page: Page, signedIn = true, quizQuestions = questions) {
  if (signedIn) {
    await page.addInitScript((id) => {
      localStorage.setItem("sb-127-auth-token", JSON.stringify({
        user: { id, email: "student@example.test" }, token_type: "bearer",
        access_token: "fixture-token", refresh_token: "fixture-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
    }, studentId);
  }
  const study = { ...emptyStudy, progress: { [taskId]: { ...emptyProgress, solvedAt: new Date().toISOString() } } };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.origin !== api) return route.abort();
    const table = url.pathname.split("/").pop();
    switch (table) {
      case "codeproof_profiles":
        return route.fulfill({ json: { id: studentId, role: "student", name: "Студент", blocked: false } });
      case "codeproof_site_names":
        return route.fulfill({ json: [
          { key: "task.first-query.requirement", value: "Выведите name из products по условию преподавателя." },
        ] });
      case "codeproof_training_database":
        return route.fulfill({ json: { revision: "1", config: { rows: {}, names: { products: "goods", name: "title" } } } });
      case "codeproof_quizzes":
        return route.fulfill({ json: [{ task_id: taskId, questions: quizQuestions }] });
      case "codeproof_study":
        return route.fulfill({ json: route.request().method() === "GET"
          ? [{ state: study, revision: "1" }] : { revision: route.request().postDataJSON().revision } });
      case "codeproof_quiz_results":
        return route.fulfill({ json: route.request().method() === "GET"
          ? [] : { completed_at: route.request().postDataJSON().completed_at } });
      default:
        return route.abort();
    }
  });
}

async function clickRequest(page: Page, button: Locator) {
  const [request] = await Promise.all([
    page.waitForRequest((request) => request.url() === assistantUrl && request.method() === "POST"),
    button.click(),
  ]);
  return request.postDataJSON();
}

const reply = (route: Route, text: string) => route.fulfill({ json: { data: { text } } });

test("разбор учитывает проверенный SQL и опубликованную схему, вопрос — текущий черновик", async ({ page }) => {
  await mockCourse(page);
  await page.route(assistantUrl, (route) => reply(route, "Проверьте список столбцов."));
  await page.goto(taskPath);
  const editor = page.getByTestId("sql-editor");
  const panel = page.getByRole("complementary", { name: "Помощник по SQL" });
  const explain = panel.getByRole("button", { name: "Объяснить ошибку" });
  await expect(page.getByText("Выведите title из goods по условию преподавателя.", { exact: true })).toBeVisible();
  async function replaceSql(value: string) {
    await editor.click();
    await editor.press("ControlOrMeta+a");
    await page.keyboard.insertText(value);
    await expect(editor).toHaveText(value);
  }
  const syntax = "SELECT FROM goods;";
  await replaceSql(syntax);
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  await expect(explain).toBeVisible();
  await replaceSql("SELECT 7;");
  const failed = await clickRequest(page, explain);
  expect(failed).toEqual({ mode: "explain-error", context: {
    taskId, taskText: expect.stringContaining("Выведите title из goods по условию преподавателя."),
    schema: expect.objectContaining({ goods: expect.arrayContaining(["title", "price"]) }),
    sql: syntax, feedback: expect.stringMatching(/syntax/i),
  } });
  expect(failed.context.schema).not.toHaveProperty("products");
  await expect(panel.getByText("Проверьте список столбцов.")).toBeVisible();

  const mismatch = "SELECT id FROM goods;";
  await replaceSql(mismatch);
  await page.getByRole("button", { name: "Проверить решение" }).click();
  await expect(page.getByText(/Нужно столбцов:/).first()).toBeVisible();
  const current = "SELECT title, price FROM goods; -- " + "длинный_комментарий".repeat(6);
  await replaceSql(current);
  const checked = await clickRequest(page, explain);
  expect(checked).toEqual({ ...failed, context: { ...failed.context, sql: mismatch, feedback: expect.stringMatching(/столбцов/i) } });

  const question = "Какие поля здесь нужны?";
  await panel.getByRole("textbox", { name: "Задать вопрос" }).fill(question);
  await page.route(assistantUrl, (route) => route.fulfill({ status: 503, json: { error: "offline" } }), { times: 1 });
  const asked = await clickRequest(page, panel.getByRole("button", { name: "Отправить" }));
  expect(asked).toEqual({ mode: "ask", context: {
    taskId, taskText: failed.context.taskText, schema: failed.context.schema, sql: current, question,
  } });
  await expect(panel.getByRole("alert")).toBeVisible();
  await replaceSql("SELECT 8;");
  const retry = panel.getByRole("button", { name: "Повторить запрос" });
  await page.route(assistantUrl, (route) => route.fulfill({ json: { text: "Неверный формат" } }), { times: 1 });
  expect(await clickRequest(page, retry)).toEqual(asked);
  await expect(panel.getByRole("alert")).toContainText("ответ");
  await expect(panel.getByText("Неверный формат")).toHaveCount(0);
  expect(await clickRequest(page, retry)).toEqual(asked);
  await expect(panel.getByText("Проверьте список столбцов.")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByText("Отправленный вопрос и SQL").click();
  await expect(panel.locator("pre")).toHaveText(current);
  await expect(panel.getByRole("textbox", { name: "Задать вопрос" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("ответ, пришедший после перехода, относится к исходному заданию", async ({ page }) => {
  await mockCourse(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route(assistantUrl, async (route) => {
    await pending;
    await reply(route, "Ответ для исходного задания.");
  });
  await page.goto(taskPath);
  const question = page.getByRole("textbox", { name: "Задать вопрос" });
  await question.fill("Как читать условие?");
  await clickRequest(page, page.getByRole("button", { name: "Отправить" }));
  await expect(page.getByText("Готовим ответ…")).toBeVisible();
  await page.getByRole("link", { name: "Следующее задание" }).click();
  await expect(page).toHaveURL(/\/practice\/premium-products\/$/);
  release();
  await expect(question).toBeVisible();
  await expect(page.getByText("Ответ для исходного задания.")).toHaveCount(0);
  await page.getByRole("link", { name: "Предыдущее задание" }).click();
  await expect(page.getByText("Ответ для исходного задания.")).toBeVisible();
});

test("длинный контекст оставляет условие и укладывается в ограничения помощника", async ({ page }) => {
  await mockCourse(page);
  const table = "products_" + "nested_".repeat(5) + "1";
  const requirement = "Выведите name из products по условию преподавателя.";
  await page.route(`${api}/rest/v1/codeproof_site_names**`, (route) => route.fulfill({ json: [
    { key: "task.first-query.description", value: "products ".repeat(200).trim() },
    { key: "task.first-query.requirement", value: requirement },
  ] }));
  await page.route(`${api}/rest/v1/codeproof_training_database**`, (route) => route.fulfill({ json: {
    revision: "1", config: { rows: {}, names: { products: table } },
  } }));
  await page.route(assistantUrl, (route) => reply(route, "Сверьте имя таблицы со схемой."));
  await page.goto(taskPath);

  const editor = page.getByTestId("sql-editor");
  await editor.fill(`SELECT * FROM ${"unknown_table_".repeat(400)};`);
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Помощник по SQL" });
  const failed = await clickRequest(page, panel.getByRole("button", { name: "Объяснить ошибку" }));
  expect(failed.context.taskText.length).toBeLessThanOrEqual(MAX_ASSISTANT_TASK_TEXT_LENGTH);
  expect(failed.context.taskText.endsWith(requirement.replace("products", table))).toBe(true);
  expect(failed.context.feedback).toMatch(/^Не найдена таблица/);
  expect(failed.context.feedback.length).toBe(MAX_ASSISTANT_FEEDBACK_LENGTH);

  await expect(panel.getByText("Сверьте имя таблицы со схемой.")).toBeVisible();
  const question = panel.getByRole("textbox", { name: "Задать вопрос" });
  await expect(question).toHaveAttribute("maxlength", String(MAX_ASSISTANT_QUESTION_LENGTH));
  await question.fill("а".repeat(MAX_ASSISTANT_QUESTION_LENGTH + 1));
  const asked = await clickRequest(page, panel.getByRole("button", { name: "Отправить" }));
  expect(asked.context.question).toHaveLength(MAX_ASSISTANT_QUESTION_LENGTH);
});

test("разбор теста отправляет только ошибки завершённой попытки", async ({ page }) => {
  await mockCourse(page);
  const hints = ["ORDER BY сортирует строки.", "Для NULL нужен IS NULL."];
  await page.route(assistantUrl, (route) => {
    const { mistakes } = route.request().postDataJSON().context;
    return reply(route, hints[questions.findIndex(({ prompt }) => prompt === mistakes[0].question)]);
  });
  await page.goto(`/quiz/?task=${taskId}`);
  const review = page.getByRole("button", { name: "Разобрать ошибки с ИИ" });
  await expect(review).toHaveCount(0);
  for (const [first, second, mistake] of [[1, 0, 0], [0, 1, 1]]) {
    await page.getByRole("button", { name: questions[0].options[first], exact: false }).click();
    await page.getByRole("button", { name: "Следующий вопрос" }).click();
    await page.getByRole("button", { name: questions[1].options[second], exact: false }).click();
    await expect(page.getByText(/Итоговый балл: 1 из 2/)).toBeVisible();
    const body = await clickRequest(page, review);
    const failed = questions[mistake];
    expect(body).toEqual({ mode: "review-quiz", context: { taskId, mistakes: [
      { question: failed.prompt, given: failed.options[1], correct: failed.options[0] },
    ] } });
    await expect(page.getByText(hints[mistake], { exact: true })).toBeVisible();
    const assistant = page.getByRole("region", { name: "Разбор ошибок с ИИ" });
    await expect(assistant.getByRole("heading", { name: "Короткое упражнение" })).toBeVisible();
    await expect(assistant).toContainText(failed.prompt);
    if (mistake === 0) await page.getByRole("button", { name: "Новая попытка" }).click();
  }
});

test("помощник получает до трёх ошибок, а тест показывает весь разбор", async ({ page }) => {
  const length = MAX_QUIZ_REVIEW_ITEM_LENGTH + 1;
  const quizQuestions = Array.from({ length: QUIZ_REVIEW_FOCUS_COUNT + 1 }, (_, index) => ({
    id: `long-${index}`,
    prompt: `Вопрос ${index + 1}: `.padEnd(length, "в"),
    options: ["Правильный: ".padEnd(length, "п"), "Неправильный: ".padEnd(length, "н")],
    correctIndex: 0,
    explanation: "",
  }));
  await mockCourse(page, true, quizQuestions);
  await page.route(assistantUrl, (route) => reply(route, "Сравните условия в первых вопросах."));
  await page.goto(`/quiz/?task=${taskId}`);
  for (const [index] of quizQuestions.entries()) {
    await page.getByRole("group", { name: /Выбери ответ на вопрос/ }).getByRole("button").nth(1).click();
    if (index < quizQuestions.length - 1) {
      await page.getByRole("button", { name: "Следующий вопрос" }).click();
    }
  }
  const review = page.getByRole("region", { name: "Разбор ошибок", exact: true });
  await expect(review.locator("article")).toHaveCount(quizQuestions.length);
  await expect(review.getByRole("heading", { name: quizQuestions.at(-1)!.prompt })).toBeVisible();
  const body = await clickRequest(page, review.getByRole("button", { name: "Разобрать ошибки с ИИ" }));
  expect(body.context.mistakes).toEqual(quizQuestions.slice(0, QUIZ_REVIEW_FOCUS_COUNT).map((question) => ({
    question: question.prompt.slice(0, MAX_QUIZ_REVIEW_ITEM_LENGTH),
    given: question.options[1].slice(0, MAX_QUIZ_REVIEW_ITEM_LENGTH),
    correct: question.options[0].slice(0, MAX_QUIZ_REVIEW_ITEM_LENGTH),
  })));
});

test("гость видит приглашение войти, панель располагается рядом или под редактором", async ({ page }) => {
  await mockCourse(page, false);
  let calls = 0;
  await page.route(assistantUrl, (route) => { calls++; return route.abort(); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(taskPath);
  const panel = page.getByRole("complementary", { name: "Помощник по SQL" });
  await expect(panel.getByRole("link", { name: "Войти" })).toBeVisible();
  const editor = page.getByTestId("sql-editor");
  await expect(editor).toBeVisible();
  const card = page.locator(".editor-card");
  const desktop = (await card.boundingBox())!;
  expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(desktop.x + desktop.width - 1);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = (await card.boundingBox())!;
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(mobile.y + mobile.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText("SELECT title, price FROM goods;");
  await page.getByRole("button", { name: "Проверить решение" }).click();
  await expect(page.getByRole("heading", { name: "Отлично, решение работает!" })).toBeVisible();
  await page.goto(`/quiz/?task=${taskId}`);
  await page.getByRole("button", { name: /WHERE/ }).click();
  await page.getByRole("button", { name: "Следующий вопрос" }).click();
  await page.getByRole("button", { name: /IS NULL/ }).click();
  await expect(page.getByRole("link", { name: "Войдите в аккаунт" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Разобрать ошибки с ИИ" })).toHaveCount(0);
  expect(calls).toBe(0);
});
