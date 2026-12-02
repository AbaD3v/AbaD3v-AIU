import { expect, test } from "@playwright/test";

test("гость выполняет запрос и сохраняет решённое задание после перезагрузки", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Начать практику", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Первый взгляд на каталог" })).toBeVisible();
  const assistant = page.getByRole("complementary", { name: "Помощник по SQL" });
  await expect(assistant).toContainText("ИИ-помощник недоступен в локальном деморежиме.");
  await expect(assistant.getByRole("link", { name: "Войти" })).toHaveCount(0);

  const query = "SELECT name, price FROM products ORDER BY name;";
  const editor = page.getByTestId("sql-editor");
  await editor.fill(query);
  await page.getByRole("button", { name: "Запустить", exact: true }).click();

  const result = page.getByRole("region", { name: "Таблица результатов" });
  await expect(result.getByRole("columnheader", { name: "name", exact: true })).toBeVisible();
  await expect(result.getByRole("columnheader", { name: "price", exact: true })).toBeVisible();
  const firstProduct = result.getByRole("row").nth(1).getByRole("cell");
  await expect(firstProduct.nth(1)).toHaveText(/\S/);
  await expect(firstProduct.nth(2)).toHaveText(/^\d+(?:\.\d+)?$/);

  const solved = page.getByText("Решено", { exact: true });
  await expect(solved).toHaveCount(0);
  await page.getByRole("button", { name: "Проверить решение", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Отлично, решение работает!" })).toBeVisible();
  await expect(solved).toBeVisible();

  await page.reload();
  await expect(editor).toHaveText(query);
  await expect(solved).toBeVisible();
});
