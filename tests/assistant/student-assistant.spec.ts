import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { emptyProgress, emptyStudy } from "../../app/lib/sql/progress";

const api = "http://127.0.0.1:54321";
const assistantUrl = `${api}/functions/v1/sql-assistant`;
const studentId = "a84ba409-9052-4675-81b9-e34508cdbccb";
const taskId = "first-query";
const taskPath = "/practice/first-query/";
const questions = [
  { id: "sort", prompt: "Что задаёт порядок строк?", options: ["ORDER BY", "WHERE"], correctIndex: 0, explanation: "" },
  { id: "null", prompt: "Как найти отсутствующее значение?", options: ["IS NULL", "= NULL"], correctIndex: 0, explanation: "" },
];

async function mockCourse(page: Page, signedIn = true) {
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
        return route.fulfill({ json: [{ task_id: taskId, questions }] });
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

const sqlExample = [
  "SELECT",
  '  title AS "' + "подробное_название_товара_".repeat(12) + '",',
  "  price",
  "FROM goods",
  "WHERE price > 100;",
].join("\n");
const fence = "\x60".repeat(3);
const formattedAnswer = [
  "**Проверьте условие.** Добавьте WHERE после \x60FROM goods\x60.",
  "",
  "Сравните результат с примером ниже. <em>Обычный текст</em>",
  "",
  "- Выберите нужные столбцы.",
  "- Проверьте граничное значение.",
  "",
  "1. Выполните запрос.",
  "2. Сравните число строк.",
  "",
  fence + "sql",
  sqlExample,
  fence,
  "",
  "Если результат отличается, изучите каждое условие отдельно и сравните число строк.",
  "",
  "Длинное имя поля " + "идентификатор".repeat(16),
  "",
  "Сначала проверьте одну строку, которая попадает ровно на границу условия.",
].join("\n");

async function checkFormattedAnswer(parent: Locator) {
  const answer = parent.getByRole("region", { name: "Ответ помощника" });
  await expect(answer.locator("p").filter({ hasText: "Сравните результат" })).toContainText("<em>Обычный текст</em>");
  await expect(answer.locator("em")).toHaveCount(0);
  await expect(answer.locator("strong")).toHaveText("Проверьте условие.");
  await expect(answer.locator("p code")).toHaveText(["WHERE", "FROM goods"]);
  await expect(answer.locator("ul > li")).toHaveCount(2);
  await expect(answer.locator("ol > li")).toHaveCount(2);
  await expect(answer.getByRole("region", { name: "SQL-пример" }).locator("code")).toHaveJSProperty("textContent", sqlExample);
  return answer;
}

async function checkCodeScroll(answer: Locator) {
  const code = answer.getByRole("region", { name: "SQL-пример" });
  const overflow = await code.evaluate((element) => {
    element.scrollLeft = 80;
    return element.scrollLeft > 0 && element.scrollWidth > element.clientWidth;
  });
  expect(overflow).toBe(true);
}

async function checkCopy(page: Page, answer: Locator) {
  await answer.getByRole("button", { name: "Копировать", exact: true }).click();
  await expect(answer.getByRole("button", { name: "Скопировано", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(sqlExample);
}

test("разбор учитывает проверенный SQL и схему, вопрос — черновик, повтор показывает форматированный ответ", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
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
  await page.route(assistantUrl, (route) => reply(route, formattedAnswer), { times: 1 });
  expect(await clickRequest(page, retry)).toEqual(asked);
  const answer = await checkFormattedAnswer(panel);

  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panel.getByRole("textbox", { name: "Задать вопрос" })).toBeEditable();
    await expect(editor).toBeEditable();
    await checkCodeScroll(answer);
    const editorCard = (await page.locator(".editor-card").boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    if (width === 390) {
      expect(panelBox.y).toBeGreaterThanOrEqual(editorCard.y + editorCard.height - 1);
    } else {
      expect(panelBox.x).toBeGreaterThanOrEqual(editorCard.x + editorCard.width - 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }

  const lastParagraph = answer.getByText("Сначала проверьте одну строку", { exact: false });
  await lastParagraph.scrollIntoViewIfNeeded();
  await expect(lastParagraph).toBeInViewport();
  await checkCopy(page, answer);
  await panel.getByText("Отправленный вопрос и SQL").click();
  await expect(panel.locator("details pre")).toHaveText(current);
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

test("разбор теста отправляет только ошибки и показывает форматированный ответ после повтора", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCourse(page);
  const bareSql = "WITH catalog AS (\n  SELECT title FROM goods\n)\nSELECT title\nFROM catalog;";
  await page.route(assistantUrl, (route) => {
    const { mistakes } = route.request().postDataJSON().context;
    return reply(route, mistakes[0].question === questions[0].prompt
      ? formattedAnswer
      : "Для NULL нужен IS NULL.\n\n" + bareSql);
  });
  await page.route(assistantUrl, (route) => route.fulfill({ status: 503, json: { error: "offline" } }), { times: 1 });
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
    const assistant = page.getByRole("region", { name: "Разбор ошибок с ИИ" });
    if (mistake === 0) {
      await expect(assistant.getByRole("alert")).toBeVisible();
      const retry = assistant.getByRole("button", { name: "Повторить запрос" });
      expect(await clickRequest(page, retry)).toEqual(body);
      const answer = await checkFormattedAnswer(assistant);
      await checkCodeScroll(answer);
      await checkCopy(page, answer);
    } else {
      const answer = assistant.getByRole("region", { name: "Ответ помощника" });
      await expect(answer.getByText("Для NULL нужен IS NULL.", { exact: true })).toBeVisible();
      await expect(answer.getByRole("region", { name: "SQL-пример" })).toHaveJSProperty("textContent", bareSql);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(assistant.getByRole("heading", { name: "Короткое упражнение" })).toBeVisible();
    await expect(assistant).toContainText(failed.prompt);
    if (mistake === 0) await page.getByRole("button", { name: "Новая попытка" }).click();
  }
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
