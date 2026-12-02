import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import React from "react";
import { tasks } from "../app/lib/sql/course";
import { resolveReferenceCard, resolveReferenceCards } from "../app/lib/sql/reference";
import {
  cloudNameKeys, MAX_NAME_LENGTH, mergeNameChanges, nameDefaults, nameGroups,
  referenceCardFields, referenceCardKey, resolveName, type NameValues,
} from "../app/lib/site-names/registry";
import { saveSiteNames, siteNamesStorageKey, useNameValues } from "../app/lib/site-names/store";

test("reference defaults follow training database names and explicit edits survive until reset", () => {
  const { id } = tasks[0];
  const config = { names: { customers: "clients", name: "display_name" }, rows: {} };
  const exampleKey = referenceCardKey(id, "example");
  const theoryKey = referenceCardKey(id, "theory");
  const published: NameValues = {
    [referenceCardKey(id, "title")]: "Опубликованный заголовок",
    [referenceCardKey(id, "tags")]: "SELECT / FROM",
    [theoryKey]: "Таблица customers, поле name.",
    [exampleKey]: "SELECT name FROM customers;",
  };
  const defaults = resolveReferenceCard(id, {}, config, published);
  assert.ok(defaults);
  assert.equal(defaults.theory, "Таблица clients, поле display_name.");
  assert.match(defaults.example, /"clients"/);
  assert.match(defaults.example, /"display_name"/);
  const values = { [exampleKey]: "SELECT 'customers.name' AS note;", [theoryKey]: "Авторское объяснение customers.name" };
  const edited = resolveReferenceCard(id, values, config, published);
  assert.ok(edited);
  assert.equal(edited.example, values[exampleKey]);
  assert.equal(edited.theory, values[theoryKey]);
  assert.deepEqual(resolveReferenceCard(id, mergeNameChanges(values, { [exampleKey]: null, [theoryKey]: null }), config, published), defaults);
  assert.deepEqual(resolveReferenceCards({}, config, {}), []);
  assert.deepEqual(resolveReferenceCards({}, config, mergeNameChanges(published, { [exampleKey]: null })), []);
  assert.deepEqual(resolveReferenceCards({}, config, published).map(({ task }) => task.id), [id]);
});

test("reference keys only use cloud values and title fallback follows renamed tasks", () => {
  const labelKeys = new Set(nameGroups.flatMap((group) => group.fields.map((field) => field.key)));
  for (const task of tasks) {
    for (const field of referenceCardFields) {
      const key = referenceCardKey(task.id, field);
      assert.equal(nameDefaults.has(key), false);
      assert.ok(cloudNameKeys.has(key));
      assert.equal(resolveName(key, {}), "");
      assert.equal(labelKeys.has(key), false, "card fields use the dedicated multiline editor");
      assert.match(key, /^[A-Za-z0-9._-]{1,128}$/);
    }
  }
  assert.equal(nameDefaults.has("reference.orderSteps"), false);
  assert.ok(cloudNameKeys.has("reference.orderSteps"));

  const taskKey = `task.${tasks[0].id}` as const;
  const titleKey = referenceCardKey(tasks[0].id, "title");
  const values: NameValues = { [taskKey]: "Название задания", [titleKey]: "Отдельная карточка" };
  assert.equal(resolveName(titleKey, values), "Отдельная карточка");
  assert.equal(resolveName(taskKey, values), "Название задания");
  assert.equal(resolveName(titleKey, mergeNameChanges(values, { [titleKey]: null })), "Название задания");
});

test("local storage ignores old reference edits and still supports other site names", async (context) => {
  context.mock.method(React, "useSyncExternalStore", <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot());
  const records = new Map<string, string>();
  const sessions = new Map<string, string>();
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => { records.set(key, value); },
    removeItem: (key: string) => { records.delete(key); },
  };
  const browser = Object.assign(new EventTarget(), {
    localStorage: storage,
    sessionStorage: { getItem: (key: string) => sessions.get(key) ?? null,
      removeItem: (key: string) => { sessions.delete(key); } },
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  const admin = { id: "12345678-1234-1234-1234-123456789abc", name: "Admin", login: "admin",
    role: "admin", blocked: false, salt: "0".repeat(32), hash: "0".repeat(64) };
  records.set("codeproof.accounts.v1", JSON.stringify([admin]));
  sessions.set("codeproof.session.v1", admin.id);
  records.set(siteNamesStorageKey, JSON.stringify({
    "reference.card.first-query.title": "Старая правка",
    "reference.orderSteps": "Старый текст",
  }));
  const title = "catalog.heading";
  const description = "catalog.referenceDescription";
  const readAfterReload = () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=commonjs", "-e", `
      const { readFileSync } = require('node:fs');
      const React = require('react');
      React.useSyncExternalStore = (_subscribe, snapshot) => snapshot();
      const records = new Map(JSON.parse(readFileSync(0, 'utf8')));
      globalThis.window = { localStorage: { getItem: key => records.get(key) ?? null } };
      const { useNameValues } = require('./app/lib/site-names/store.ts');
      process.stdout.write(JSON.stringify(useNameValues()));
    `], { input: JSON.stringify([...records]), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as NameValues;
  };

  try {
    assert.deepEqual(useNameValues(), {});
    await assert.rejects(saveSiteNames({ "reference.card.first-query.title": "Правка" }), /Неизвестное название/);
    await assert.rejects(saveSiteNames({ "reference.orderSteps": "SELECT" }), /Неизвестное название/);
    const changes = { [title]: "  Выбор столбцов  ",
      [description]: "Первая строка.\nВторая строка.", "site.name": "Учебный сайт" };
    await saveSiteNames(changes);
    assert.equal(useNameValues()[title], "Выбор столбцов");
    assert.equal(readAfterReload()[description], changes[description]);

    await saveSiteNames({ [description]: "я".repeat(MAX_NAME_LENGTH) });
    const before = records.get(siteNamesStorageKey);
    for (const invalid of [
      { [title]: "Не сохранять часть", [description]: " " },
      { [title]: "Не сохранять часть", [description]: "x".repeat(MAX_NAME_LENGTH + 1) },
      { "reference.card.unknown.title": "Нет такой карточки" },
    ]) {
      await assert.rejects(saveSiteNames(invalid));
      assert.equal(records.get(siteNamesStorageKey), before, "an invalid field rejects the whole batch");
    }

    browser.localStorage = { ...storage, setItem: () => { throw new Error("quota"); } };
    await assert.rejects(saveSiteNames({ [title]: "Не сохранится" }), /Не удалось сохранить/);
    assert.equal(useNameValues()[title], "Выбор столбцов");
    browser.localStorage = storage;
    await saveSiteNames({ [title]: null, [description]: null });
    const reset = readAfterReload();
    assert.equal(reset[title], undefined);
    assert.equal(reset[description], undefined);
    assert.equal(reset["site.name"], "Учебный сайт", "reset only affects the selected keys");

    for (const account of [{ ...admin, role: "student" }, { ...admin, blocked: true }]) {
      records.set("codeproof.accounts.v1", JSON.stringify([account]));
      sessions.set("codeproof.session.v1", admin.id);
      await assert.rejects(saveSiteNames({ [title]: "Запрещено" }), /администратора/);
    }
    sessions.clear();
    await assert.rejects(saveSiteNames({ [title]: "Запрещено" }), /администратора/);
    assert.deepEqual(useNameValues(), reset);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});
