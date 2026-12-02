import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { emptyProgress, emptyStudy } from "../../app/lib/sql/progress";
import { createShopData, DATASET_COUNT } from "../../app/lib/sql/schema";

test.use({ viewport: { width: 1440, height: 900 } });

const api = "http://127.0.0.1:54321";
const assistantUrl = `${api}/functions/v1/sql-assistant`;
const studentId = "a84ba409-9052-4675-81b9-e34508cdbccb";
const secondStudentId = "0e020f1b-845b-401c-b628-58a5b6cc40dc";
const fixtureAccountKey = "codeproof.e2e.account-id";
const taskId = "first-query";
const taskPath = "/practice/first-query/";
const studentName = (id?: string) => id === secondStudentId ? "Второй студент" : "Первый студент";
const questions = [
  { id: "sort", prompt: "Что задаёт порядок строк?", options: ["ORDER BY", "WHERE"], correctIndex: 0, explanation: "" },
  { id: "null", prompt: "Как найти отсутствующее значение?", options: ["IS NULL", "= NULL"], correctIndex: 0, explanation: "" },
];
const datasets = Array.from({ length: DATASET_COUNT }, (_, variant) => ({ variant, rows: createShopData(variant) }));

async function mockCourse(page: Page, signedIn = true) {
  if (signedIn) {
    await page.addInitScript(({ defaultId, accountKey }) => {
      const id = sessionStorage.getItem(accountKey) ?? defaultId;
      localStorage.setItem("sb-127-auth-token", JSON.stringify({
        user: { id, email: "student@example.test" }, token_type: "bearer",
        access_token: "fixture-token", refresh_token: "fixture-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
    }, { defaultId: studentId, accountKey: fixtureAccountKey });
  }
  const study = { ...emptyStudy, progress: { [taskId]: { ...emptyProgress, solvedAt: new Date().toISOString() } } };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.origin !== api) return route.abort();
    const table = url.pathname.split("/").pop();
    switch (table) {
      case "codeproof_profiles": {
        const id = url.searchParams.get("id")?.replace(/^eq\./, "") ?? studentId;
        return route.fulfill({ json: { id, role: "student", name: studentName(id), blocked: false } });
      }
      case "codeproof_site_names":
        return route.fulfill({ json: [
          { key: "task.first-query.requirement", value: "Выведите name из products по условию преподавателя." },
        ] });
      case "codeproof_training_database":
        return route.fulfill({ json: { revision: "1", config: { rows: {}, names: { products: "goods", name: "title" } } } });
      case "codeproof_training_datasets":
        return route.fulfill({ json: url.searchParams.get("variant") === "eq.0" ? datasets[0] : datasets.slice(1) });
      case "codeproof_quizzes":
        return route.fulfill({ json: [{ task_id: taskId, questions }] });
      case "codeproof_study": {
        const id = url.searchParams.get("user_id")?.replace(/^eq\./, "");
        return route.fulfill({ json: route.request().method() === "GET"
          ? [{ state: { ...study, name: studentName(id) }, revision: "1" }] : { revision: route.request().postDataJSON().revision } });
      }
      case "codeproof_quiz_results":
        return route.fulfill({ json: route.request().method() === "GET"
          ? [] : { completed_at: route.request().postDataJSON().completed_at } });
      case "sql-assistant":
        return route.fulfill({ status: 503, json: { error: "offline" } });
      default:
        return route.abort();
    }
  });
}

async function captureRequest(page: Page, send: () => Promise<void>) {
  const [request] = await Promise.all([
    page.waitForRequest((request) => request.url() === assistantUrl && request.method() === "POST"
      && request.postDataJSON().mode !== "suggest-question"),
    send(),
  ]);
  return request.postDataJSON();
}

async function mockConversation(page: Page, handler: (route: Route) => void | Promise<void>, once = false) {
  let used = false;
  await page.route(assistantUrl, (route) => {
    if (route.request().postDataJSON()?.mode === "suggest-question" || (once && used)) return route.fallback();
    used = true;
    return handler(route);
  });
}

const clickRequest = (page: Page, button: Locator) => captureRequest(page, () => button.click());
const reply = (route: Route, text: string) => route.fulfill({ json: { data: { text } } });
const suggest = (route: Route, question: string) => route.fulfill({ json: { data: { question } } });
const assistantPanel = (page: Page) => page.getByRole("complementary", { name: "Помощник по SQL" });
const assistantDialog = (page: Page) => page.getByRole("dialog", { name: "Помощник по SQL" });
const chatToggle = (page: Page) => page.getByRole("button", { name: "ИИ-помощник" });
const chatLog = (panel: Locator) => panel.getByRole("log", { name: "Переписка с помощником" });
const chatTurns = (panel: Locator) => chatLog(panel).locator(":scope > ol > li");
const suggestedQuestion = (panel: Locator) => panel.getByRole("button", { name: /^Вставить предложенный вопрос:/ });

async function replaceSql(page: Page, sql: string) {
  const editor = page.getByTestId("sql-editor");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(sql);
  await expect(editor).toHaveText(sql);
}

async function checkInsertedQuestion(field: Locator, question: string) {
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(question);
  await expect(field).toHaveJSProperty("selectionStart", question.length);
  await expect(field).toHaveJSProperty("selectionEnd", question.length);
}

test("практикум загружает видимую базу сразу, а скрытые наборы один раз при проверке", async ({ page }) => {
  await mockCourse(page);
  const requests: (string | null)[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/rest/v1/codeproof_training_datasets") requests.push(url.searchParams.get("variant"));
  });
  await page.goto(taskPath);
  await replaceSql(page, "SELECT title, price FROM goods;");
  await expect(page.getByRole("button", { name: "Запустить", exact: true })).toBeEnabled();
  expect(requests).toContain("eq.0");
  expect(requests).not.toContain("gt.0");

  const check = page.getByRole("button", { name: "Проверить решение" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await check.click();
    await expect(page.getByRole("heading", { name: "Отлично, решение работает!" })).toBeVisible();
  }
  expect(requests.filter((variant) => variant === "gt.0")).toHaveLength(1);
});

test("подсказка вставляется мышью и клавиатурой, обновляется после ошибки SQL и не блокирует отправку", async ({ page }) => {
  const initial = "Какие столбцы нужны в моём запросе?";
  const beforeRun = "Как проверить список столбцов после SELECT?";
  const afterError = "Зачем нужна запятая перед FROM в моём запросе?";
  const syntax = "SELECT category, FROM goods;";
  const offlineSql = "SELECT title FROM goods;";
  const requests: { taskId: string; taskText: string; schema: object; sql: string; feedback?: string }[] = [];
  await mockCourse(page);
  await page.route(assistantUrl, (route) => {
    const { mode, context } = route.request().postDataJSON();
    if (mode === "ask") return reply(route, "Уточните список столбцов.");
    expect(mode).toBe("suggest-question");
    requests.push(context);
    if (context.sql === offlineSql) return route.fulfill({ status: 502, json: { error: "provider_error" } });
    return suggest(route, context.feedback ? afterError : context.sql === syntax ? beforeRun : initial);
  });
  await page.goto(taskPath);
  const panel = assistantPanel(page);
  const field = panel.getByRole("textbox", { name: "Задать вопрос" });
  const hint = suggestedQuestion(panel);
  const turns = chatTurns(panel);
  await expect(hint).toHaveText(initial);
  expect(requests[0]).toMatchObject({
    taskId,
    taskText: expect.stringContaining("Выведите title из goods по условию преподавателя."),
    schema: expect.objectContaining({ goods: expect.arrayContaining(["title", "price"]) }),
  });
  expect(requests[0]).not.toHaveProperty("feedback");
  await expect(field).toHaveValue("");
  await expect(turns).toHaveCount(0);
  await hint.click();
  await checkInsertedQuestion(field, initial);
  await expect(hint).toBeHidden();

  await field.fill("");
  await expect(hint).toHaveText(initial);
  await field.press("Tab");
  await expect(hint).toBeFocused();
  await hint.press("Space");
  await checkInsertedQuestion(field, initial);
  const edited = "Как указать только два нужных столбца?";
  await field.fill(edited);
  const send = panel.getByRole("button", { name: "Отправить" });
  expect((await clickRequest(page, send)).context.question).toBe(edited);
  await expect(turns).toHaveCount(1);

  await assistantDialog(page).getByRole("button", { name: "Закрыть помощник" }).click();
  await chatToggle(page).click();
  await expect(hint).toHaveText(initial);
  expect(requests).toHaveLength(1);

  await replaceSql(page, syntax);
  await expect(hint).toHaveText(beforeRun);
  expect(requests.at(-1)).toMatchObject({ sql: syntax });
  expect(requests.at(-1)).not.toHaveProperty("feedback");
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  await expect(hint).toHaveText(afterError);
  expect(requests.at(-1)).toMatchObject({ sql: syntax, feedback: expect.stringMatching(/syntax/i) });
  await expect(turns).toHaveCount(1);

  const providerFailure = page.waitForResponse((response) => response.url() === assistantUrl && response.status() === 502);
  await replaceSql(page, offlineSql);
  await providerFailure;
  expect(requests.at(-1)).toMatchObject({ sql: offlineSql });
  expect(requests.at(-1)).not.toHaveProperty("feedback");
  await expect(hint).toBeHidden();
  await field.fill("Как проверить результат вручную?");
  expect((await clickRequest(page, send)).mode).toBe("ask");
  await expect(turns.last().getByText("Уточните список столбцов.")).toBeVisible();
});

test("поздняя подсказка сохраняет введённый вопрос и отбрасывается при смене SQL или задания", async ({ page }) => {
  await mockCourse(page);
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    // Deliver late responses even if the application has already aborted its own request.
    window.fetch = (url, init) => typeof init?.body === "string" && init.body.includes('"mode":"suggest-question"')
      ? fetch(url, { ...init, signal: undefined })
      : fetch(url, init);
  });
  const held: Route[] = [];
  const nextTaskQuestion = "Как отфильтровать товары по цене?";
  await page.route(assistantUrl, (route) => {
    const { context } = route.request().postDataJSON();
    if (context.taskId !== taskId) return suggest(route, nextTaskQuestion);
    held.push(route);
  });
  async function deliver(index: number, question: string) {
    const route = held[index];
    const [response] = await Promise.all([
      page.waitForResponse((response) => response.request() === route.request()),
      suggest(route, question),
    ]);
    await response.finished();
  }

  await page.goto(taskPath);
  const panel = assistantPanel(page);
  const field = panel.getByRole("textbox", { name: "Задать вопрос" });
  const hint = suggestedQuestion(panel);
  await expect.poll(() => held.length).toBe(1);
  const ownQuestion = "Могу ли я выбрать поля в другом порядке?";
  await field.focus();
  await page.keyboard.insertText(ownQuestion);
  await deliver(0, "С каких полей начать?");
  await expect(field).toHaveValue(ownQuestion);
  await expect(hint).toBeHidden();
  await expect(chatTurns(panel)).toHaveCount(0);

  await replaceSql(page, "SELECT title FROM goods;");
  await field.fill("");
  await expect.poll(() => held.length).toBe(2);
  await replaceSql(page, "SELECT id FROM goods;");
  await expect.poll(() => held.length).toBe(3);
  await deliver(1, "Нужен ли столбец title?");
  await expect(hint).toBeHidden();

  await page.getByRole("link", { name: "Следующее задание" }).click();
  await expect(page).toHaveURL(/\/practice\/premium-products\/$/);
  await expect(hint).toHaveText(nextTaskQuestion);
  await deliver(2, "Нужен ли столбец id?");
  await expect(hint).toHaveText(nextTaskQuestion);
  await expect(field).toHaveValue("");
  await expect(chatTurns(panel)).toHaveCount(0);
});

test.describe("подсказка на телефоне", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("длинная подсказка помещается в поле и вставляется тапом", async ({ page }) => {
    const question = "Как выбрать только название и цену товара и проверить, что в результат попали все нужные строки?";
    let requests = 0;
    await mockCourse(page);
    await page.route(assistantUrl, (route) => {
      requests++;
      return suggest(route, question);
    });
    await page.goto(taskPath);
    const toggle = chatToggle(page);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(requests).toBe(0);
    await toggle.tap();
    const dialog = assistantDialog(page);
    const field = dialog.getByRole("textbox", { name: "Задать вопрос" });
    const hint = suggestedQuestion(dialog);
    await expect(hint).toHaveText(question);
    await hint.scrollIntoViewIfNeeded();
    const fieldBox = (await field.boundingBox())!;
    const hintBox = (await hint.boundingBox())!;
    expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width + 1);
    expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await hint.tap();
    await checkInsertedQuestion(field, question);
    await expect(hint).toBeHidden();
    expect(requests).toBe(1);
  });
});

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
  const syntax = "SELECT FROM goods;";
  await mockCourse(page);
  await mockConversation(page, (route) => {
    const { mode, context } = route.request().postDataJSON();
    if (mode === "ask") return reply(route, "Укажите названия и цены.");
    return reply(route, context.sql === syntax ? "Исправьте синтаксис SELECT." : "Проверьте список столбцов.");
  });
  await page.goto(taskPath);
  const panel = assistantPanel(page);
  const turns = chatTurns(panel);
  const explain = panel.getByRole("button", { name: "Объяснить ошибку" });
  await expect(page.getByText("Выведите title из goods по условию преподавателя.", { exact: true })).toBeVisible();
  await replaceSql(page, syntax);
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  await expect(explain).toBeVisible();
  await replaceSql(page, "SELECT 7;");
  const failed = await clickRequest(page, explain);
  expect(failed).toEqual({ mode: "explain-error", context: {
    taskId, taskText: expect.stringContaining("Выведите title из goods по условию преподавателя."),
    schema: expect.objectContaining({ goods: expect.arrayContaining(["title", "price"]) }),
    sql: syntax, feedback: expect.stringMatching(/syntax/i),
  } });
  expect(failed.context.schema).not.toHaveProperty("products");
  const first = turns.nth(0);
  await expect(first.getByText("Исправьте синтаксис SELECT.")).toBeVisible();
  await first.getByText("SQL из неудачной попытки", { exact: true }).click();
  await expect(first.locator("pre")).toHaveText(syntax);

  const mismatch = "SELECT id FROM goods;";
  await replaceSql(page, mismatch);
  await page.getByRole("button", { name: "Проверить решение" }).click();
  await expect(page.getByText(/Нужно столбцов:/).first()).toBeVisible();
  const current = "SELECT title, price FROM goods; -- " + "длинный_комментарий".repeat(6);
  await replaceSql(page, current);
  const checked = await clickRequest(page, explain);
  expect(checked).toEqual({ ...failed, context: { ...failed.context, sql: mismatch, feedback: expect.stringMatching(/столбцов/i) } });
  await expect(turns.nth(1).getByText("Проверьте список столбцов.")).toBeVisible();

  const question = "Какие поля здесь нужны?";
  await panel.getByRole("textbox", { name: "Задать вопрос" }).fill(question);
  await mockConversation(page, (route) => route.fulfill({ status: 503, json: { error: "offline" } }), true);
  const asked = await clickRequest(page, panel.getByRole("button", { name: "Отправить" }));
  expect(asked).toEqual({ mode: "ask", context: {
    taskId, taskText: failed.context.taskText, schema: failed.context.schema, sql: current, question,
  } });
  const last = turns.nth(2);
  await expect(last.getByRole("alert")).toBeVisible();
  await expect(turns).toHaveCount(3);
  await replaceSql(page, "SELECT 8;");
  const retry = last.getByRole("button", { name: "Повторить запрос" });
  await mockConversation(page, (route) => route.fulfill({ json: { text: "Неверный формат" } }), true);
  expect(await clickRequest(page, retry)).toEqual(asked);
  await expect(last.getByRole("alert")).toContainText("ответ");
  await expect(last.getByText("Неверный формат")).toHaveCount(0);
  await mockConversation(page, (route) => reply(route, formattedAnswer), true);
  expect(await clickRequest(page, retry)).toEqual(asked);
  const answer = await checkFormattedAnswer(last);

  await expect(turns).toHaveCount(3);
  await expect(last.getByText(question, { exact: true })).toHaveCount(1);

  const lastParagraph = answer.getByText("Сначала проверьте одну строку", { exact: false });
  await lastParagraph.scrollIntoViewIfNeeded();
  await expect(lastParagraph).toBeInViewport();
  await checkCopy(page, answer);
  await last.getByText("SQL на момент вопроса", { exact: true }).click();
  await expect(last.locator("details pre")).toHaveText(current);
  await expect(first.locator("details pre")).toHaveText(syntax);
  await expect(panel.getByRole("textbox", { name: "Задать вопрос" })).toBeVisible();
});

test("ответ, пришедший после перехода, относится к исходному заданию", async ({ page }) => {
  await mockCourse(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await mockConversation(page, async (route) => {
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
  await expect(chatTurns(assistantPanel(page))).toHaveCount(0);
  await page.getByRole("link", { name: "Предыдущее задание" }).click();
  await expect(page.getByText("Ответ для исходного задания.")).toBeVisible();
});

test("переписка сохраняет порядок, поле растёт и остаётся под прокручиваемой историей", async ({ page }) => {
  await mockCourse(page);
  let requests = 0;
  const answers = ["Длинный ответ помощника", "Второй ответ помощника", "Третий ответ помощника"];
  const body = "Проверьте, что в запросе перечислены нужные столбцы, и сравните его с условием задания.";
  await mockConversation(page, (route) => {
    const answer = [answers[requests++], ...Array.from({ length: 24 }, () => body)].join("\n\n");
    return reply(route, answer);
  });
  await page.goto(taskPath);
  const panel = assistantPanel(page);
  const textarea = panel.getByRole("textbox", { name: "Задать вопрос" });
  const send = panel.getByRole("button", { name: "Отправить" });
  const log = chatLog(panel);
  const turns = chatTurns(panel);
  const height = () => textarea.evaluate((element) => element.getBoundingClientRect().height);
  const scrollTop = () => log.evaluate((element) => element.scrollTop);
  const distanceFromEnd = () => log.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);

  await expect(textarea).toBeVisible();
  const startHeight = await height();
  await textarea.fill("Первый вопрос");
  await textarea.press("End");
  for (const line of ["Продолжение вопроса", "Третья строка", "Четвёртая строка", "Пятая строка"]) {
    await textarea.press("Shift+Enter");
    await page.keyboard.insertText(line);
  }
  const firstQuestion = "Первый вопрос\nПродолжение вопроса\nТретья строка\nЧетвёртая строка\nПятая строка";
  await expect(textarea).toHaveValue(firstQuestion);
  await expect.poll(height).toBeGreaterThan(startHeight);
  expect(requests).toBe(0);
  await expect(send).toBeEnabled();
  const first = await captureRequest(page, () => textarea.press("Enter"));
  expect(first.context.question).toBe(firstQuestion);
  await expect(textarea).toHaveValue("");
  await expect(turns.nth(0)).toContainText(answers[0]);
  await expect(turns.nth(0).getByText("Вы", { exact: true })).toBeVisible();
  await expect(turns.nth(0).getByText("Помощник", { exact: true })).toBeVisible();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
  await expect.poll(height).toBeLessThanOrEqual(startHeight + 1);

  const composerPosition = () => textarea.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  const composerBeforeScroll = await composerPosition();
  await log.press("Home");
  await expect.poll(scrollTop).toBeLessThanOrEqual(4);
  const composerAfterScroll = await composerPosition();
  expect(Math.abs(composerBeforeScroll - composerAfterScroll)).toBeLessThanOrEqual(2);
  const secondQuestion = "Второй вопрос";
  await textarea.fill(secondQuestion);
  expect(await clickRequest(page, send)).toEqual({ ...first, context: { ...first.context, question: secondQuestion } });
  await expect(turns).toHaveCount(2);
  await expect(turns.nth(0)).toContainText(answers[0]);
  await expect(turns.nth(1)).toContainText(secondQuestion);
  await expect(turns.nth(1)).toContainText(answers[1]);
  await expect.poll(scrollTop).toBeLessThanOrEqual(4);

  await log.press("End");
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
  await textarea.fill("Третий вопрос");
  await clickRequest(page, send);
  await expect(turns.nth(2)).toContainText(answers[2]);
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
});

test("переписка переживает перезагрузку вкладки и остаётся в аккаунте", async ({ page }) => {
  await mockCourse(page);
  await mockConversation(page, (route) => {
    const { question } = route.request().postDataJSON().context;
    return reply(route, question === "Вопрос первого аккаунта" ? "Ответ первому аккаунту" : "Ответ второму аккаунту");
  });
  await page.goto(taskPath);
  const panel = assistantPanel(page);
  const textarea = panel.getByRole("textbox", { name: "Задать вопрос" });
  const send = panel.getByRole("button", { name: "Отправить" });
  await textarea.fill("Вопрос первого аккаунта");
  await clickRequest(page, send);
  await expect(panel.getByText("Ответ первому аккаунту", { exact: true })).toBeVisible();
  await page.reload();
  await expect(panel.getByText("Ответ первому аккаунту", { exact: true })).toBeVisible();
  await expect(chatTurns(panel)).toHaveCount(1);

  const chooseFixtureAccount = async (id: string, name: string) => {
    await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: fixtureAccountKey, value: id });
    await page.reload();
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(textarea).toBeVisible();
  };
  await chooseFixtureAccount(secondStudentId, "Второй студент");
  await expect(chatTurns(panel)).toHaveCount(0);
  await textarea.fill("Вопрос второго аккаунта");
  await clickRequest(page, send);
  await expect(panel.getByText("Ответ второму аккаунту", { exact: true })).toBeVisible();

  await chooseFixtureAccount(studentId, "Первый студент");
  await expect(chatTurns(panel)).toHaveCount(1);
  await expect(panel.getByText("Ответ первому аккаунту", { exact: true })).toBeVisible();
  await expect(panel.getByText("Ответ второму аккаунту", { exact: true })).toHaveCount(0);
});

test("прерванный перезагрузкой запрос повторяется в той же реплике", async ({ page }) => {
  await mockCourse(page);
  await mockConversation(page, (route) => reply(route, "Ответ после перезагрузки"));
  let interrupted: Route | undefined;
  await mockConversation(page, (route) => { interrupted = route; }, true);
  await page.goto(taskPath);
  const panel = assistantPanel(page);
  await panel.getByRole("textbox", { name: "Задать вопрос" }).fill("Что проверить после запроса?");
  const original = await clickRequest(page, panel.getByRole("button", { name: "Отправить" }));
  const turns = chatTurns(panel);
  await expect(turns.getByText("Готовим ответ…", { exact: true })).toBeVisible();
  await page.reload();
  await expect(turns).toHaveCount(1);
  await expect(turns.getByRole("alert")).toBeVisible();
  await interrupted?.abort().catch(() => {});
  const retry = turns.getByRole("button", { name: "Повторить запрос" });
  expect(await clickRequest(page, retry)).toEqual(original);
  await expect(turns.getByText("Ответ после перезагрузки", { exact: true })).toBeVisible();
  await expect(turns).toHaveCount(1);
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

test("гость открывает помощник на телефоне и видит приглашение войти", async ({ page }) => {
  await mockCourse(page, false);
  let calls = 0;
  await page.route(assistantUrl, (route) => { calls++; return route.abort(); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(taskPath);
  const panel = page.getByRole("complementary", { name: "Помощник по SQL" });
  await expect(panel.getByRole("link", { name: "Войти" })).toBeVisible();
  const editor = page.getByTestId("sql-editor");
  await expect(editor).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = chatToggle(page);
  const dialog = assistantDialog(page);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(dialog.getByRole("link", { name: "Войти" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await dialog.getByRole("button", { name: "Закрыть помощник" }).click();
  await expect(dialog).toBeHidden();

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

for (const width of [390, 1024, 1440]) {
  test("открытие, прокрутка и закрытие чата при " + width + " px", async ({ page, context }) => {
    const wide = width === 1440;
    await page.setViewportSize({ width, height: 900 });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await mockCourse(page);
    await mockConversation(page, (route) => {
      const { question } = route.request().postDataJSON().context;
      return reply(route, "Ответ на " + question + "\n\n" + formattedAnswer);
    });

    await page.goto(taskPath);
    const toggle = chatToggle(page);
    const dialog = assistantDialog(page);
    const close = dialog.getByRole("button", { name: "Закрыть помощник" });
    const field = dialog.getByRole("textbox", { name: "Задать вопрос" });
    const log = chatLog(dialog);
    const turns = chatTurns(dialog);
    await expect(page.getByText("Выведите title из goods по условию преподавателя.", { exact: true })).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", wide ? "true" : "false");
    if (wide) {
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(toggle).toBeFocused();
    }
    await toggle.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-docked", String(wide));
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeInViewport();
    await expect(field).toBeEditable();

    for (let index = 1; index <= 3; index++) {
      const question = "Вопрос " + index;
      await field.fill(question);
      await clickRequest(page, dialog.getByRole("button", { name: "Отправить" }));
      await expect(turns.nth(index - 1).getByText("Ответ на " + question, { exact: true })).toBeVisible();
    }
    await expect(turns).toHaveCount(3);
    const distanceFromEnd = () => log.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
    await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
    await log.press("Home");
    await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBeLessThanOrEqual(4);
    await log.press("End");
    await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
    const answer = turns.last().getByRole("region", { name: "Ответ помощника" });
    await checkCodeScroll(answer);
    await checkCopy(page, answer);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    async function checkEditor() {
      const editor = page.getByTestId("sql-editor");
      await editor.click();
      await editor.press("ControlOrMeta+a");
      await page.keyboard.insertText("SELECT title, price FROM goods;");
      await page.getByRole("button", { name: "Проверить решение" }).click();
      await expect(page.getByRole("heading", { name: "Отлично, решение работает!" })).toBeVisible();
    }
    if (wide) {
      const card = (await page.locator(".editor-card").boundingBox())!;
      const dock = (await dialog.boundingBox())!;
      expect(card.x + card.width).toBeLessThanOrEqual(dock.x + 1);
      await checkEditor();
    }
    await field.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(toggle).toBeFocused();
    if (!wide) await checkEditor();
    await toggle.click();
    await expect(dialog).toBeVisible();
    await expect(turns).toHaveCount(3);
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(toggle).toBeFocused();
  });
}
