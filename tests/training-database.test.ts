import { test } from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { tasks } from "../app/lib/sql/course";
import { buildDatabase, executeQuery, gradeQuery, validateTrainingDatabase } from "../app/lib/sql/engine";
import { createShopData, DATASET_COUNT, datasetIdOffset, starterShopData, tables } from "../app/lib/sql/schema";
import {
  defaultTrainingDatabase, MAX_TRAINING_CONFIG_BYTES, maxTrainingRows, parseTrainingDatabase, trainingRows,
  parseTrainingDataset, trainingSql, trainingTask,
} from "../app/lib/sql/training-database";

test("renaming the training schema and editing rows preserves all lesson checks", async () => {
  const SQL = await initSqlJs();
  const { products, order_items } = createShopData();
  products[0][1] = "Новый товар";
  products[0][3] = 222.5;
  products.push([50, "Дополнительный товар", "Аудио", 150, 9, 1]);
  order_items[0][3] = 4;
  const removed = order_items.pop()!;
  order_items.push([5000, 1, 50, 2, 149.5]);
  const names = Object.fromEntries(tables.flatMap(table =>
    [table.name, ...table.fields.map(field => field.name)].map(name => [name, "demo_" + name]),
  ));
  const config = parseTrainingDatabase({ ...defaultTrainingDatabase, names, rows: { products, order_items } });
  validateTrainingDatabase(SQL, config);
  for (const task of tasks) {
    assert.equal(gradeQuery(SQL, task.id, trainingTask(task, config).solution, config).passed, true, task.id);
  }

  for (let variant = 0; variant < DATASET_COUNT; variant++) {
    const db = buildDatabase(SQL, variant, config);
    try {
      const shift = datasetIdOffset(variant);
      const reply = executeQuery(db, "SELECT demo_name, demo_price FROM demo_products WHERE demo_id = " + (1 + shift));
      assert.deepEqual(reply.rows, [["Новый товар", 222.5]]);
      assert.deepEqual(executeQuery(db, "SELECT demo_quantity FROM demo_order_items WHERE demo_id = " + (1 + shift)).rows, [[4]]);
      assert.deepEqual(executeQuery(db, "SELECT demo_product_id FROM demo_order_items WHERE demo_id = " + (5000 + shift)).rows, [[50 + shift]]);
      assert.deepEqual(executeQuery(db, "SELECT demo_id FROM demo_order_items WHERE demo_id = " + (Number(removed[0]) + shift)).rows, []);
      assert.deepEqual(db.exec("PRAGMA foreign_key_check;"), []);
    } finally {
      db.close();
    }
  }
  assert.equal(trainingSql("SELECT name FROM products WHERE name = 'products'", config),
    'SELECT "demo_name" FROM "demo_products" WHERE "demo_name" = \'products\'');
});

test("grading uses the supplied reference SQL with the published schema", async () => {
  const SQL = await initSqlJs();
  const config = parseTrainingDatabase({ ...defaultTrainingDatabase, names: { products: "goods" } });
  const reference = "SELECT name FROM products";
  const submission = "SELECT name FROM goods";
  assert.equal(gradeQuery(SQL, "first-query", submission, config).passed, false);
  assert.equal(gradeQuery(SQL, "first-query", submission, config, reference).passed, true);
});

test("published datasets drive all eight checks and preserve edited rows", async () => {
  const SQL = await initSqlJs();
  const datasets = Array.from({ length: DATASET_COUNT }, (_, index) => parseTrainingDataset(createShopData(index)));
  assert.throws(() => parseTrainingDataset({ products: datasets[0].products }), /отсутствует таблица/);
  assert.throws(() => parseTrainingDataset({ ...datasets[0], products: [[1]] }), /схемой/);
  const original = JSON.stringify(datasets);
  const config = parseTrainingDatabase({
    ...defaultTrainingDatabase,
    rows: { products: datasets[0].products.map((row, index) => index === 0 ? [row[0], "Опубликованный товар", ...row.slice(2)] : row) },
  }, datasets[0]);
  for (const [index, rows] of datasets.entries()) {
    const variant = trainingRows(config, index, datasets);
    assert.equal(variant.products[0][1], "Опубликованный товар");
    assert.equal(variant.orders[0][0], rows.orders[0][0]);
  }
  assert.equal(JSON.stringify(datasets), original, "the source datasets can be reused after grading");
  for (const task of tasks) assert.equal(gradeQuery(SQL, task.id, task.solution, config, undefined, datasets).passed, true, task.id);
});

test("training database validation rejects duplicate names and broken relationships", async () => {
  assert.throws(() => parseTrainingDatabase({ names: { products: "catalog", customers: "catalog" }, rows: {} }), /имя/);
  const SQL = await initSqlJs();
  const { orders } = createShopData();
  orders[0][1] = 999;
  const config = parseTrainingDatabase({ ...defaultTrainingDatabase, rows: { orders } });
  assert.throws(() => validateTrainingDatabase(SQL, config), /orders: FOREIGN KEY/);
});

test("legacy table replacements retain their edits and gain generated rows with valid relationships", async () => {
  const customers = structuredClone(starterShopData.customers).filter(([id]) => id !== 10);
  customers[0][1] = "Старое изменение";
  customers.push([1001, "Старый покупатель с собственным ID", "Казань", "2025-11-01"]);
  const config = parseTrainingDatabase({ names: {}, rows: { customers } });
  const visible = trainingRows(config);
  assert.equal(visible.customers.length, 199);
  assert.equal(visible.customers[0][1], "Старое изменение");
  assert.equal(visible.customers.some(([id]) => id === 10), false);
  assert.equal(visible.customers.filter(([id]) => id === 1001).length, 1);
  assert.equal(visible.orders.some(([, customer]) => customer === 1001), false);
  assert.ok(visible.order_items.length > 1000);
  const SQL = await initSqlJs();
  validateTrainingDatabase(SQL, config);
});

test("the full dataset fits the publication size limit, which is checked in UTF-8 bytes", () => {
  const rows = createShopData();
  rows.order_items[0][3] = 4;
  assert.equal(parseTrainingDatabase({ ...defaultTrainingDatabase, rows }).rows.order_items.length, 1200);
  assert.throws(() => parseTrainingDatabase({
    ...defaultTrainingDatabase,
    rows: { order_items: Array(maxTrainingRows("order_items") + 1).fill(rows.order_items[0]) },
  }), /2000 строк/);

  const products = rows.products.map((row) => [row[0], "я".repeat(1800), ...row.slice(2)]);
  const config = { ...defaultTrainingDatabase, rows: { products } };
  const bytes = () => new TextEncoder().encode(JSON.stringify(config)).length;
  for (const row of products) {
    row[1] += "x".repeat(Math.min(199, MAX_TRAINING_CONFIG_BYTES - bytes()));
    if (bytes() === MAX_TRAINING_CONFIG_BYTES) break;
  }
  assert.equal(bytes(), MAX_TRAINING_CONFIG_BYTES);
  assert.equal(parseTrainingDatabase(config).rows.products.length, 120);
  products[0][1] += "x";
  assert.throws(() => parseTrainingDatabase(config), /Учебная база слишком большая/);
});
