import type { Database, SqlJsStatic } from "sql.js";
import { checkFeedbackNames, formatCheckFeedback, type CheckFeedback } from "./check-feedback";
import { DATASET_COUNT, schemaSql, tables, type Cell } from "./schema";
import { getTask, tasks, type Task } from "./course";
import {
  databaseIdentifier,
  defaultTrainingDatabase,
  trainingRows,
  trainingSql,
  type TrainingDatabase,
  type TrainingRows,
} from "./training-database";

export type QueryResult = {
  columns: string[];
  rows: Cell[][];
  elapsed: number;
  truncated: boolean;
};
export type Check = { label: string; passed: boolean; message: string; feedback?: CheckFeedback };
export type GradeResult = {
  passed: boolean;
  checks: Check[];
  result: QueryResult;
};
export const MAX_ROWS = 1000;
export const MAX_QUERY_LENGTH = 20000;

export function buildDatabase(
  SQL: SqlJsStatic,
  variant = 0,
  config = defaultTrainingDatabase,
  datasets?: TrainingRows[],
): Database {
  const db = new SQL.Database();
  try {
    db.run("PRAGMA foreign_keys = ON;");
    db.run(trainingSql(schemaSql, config));
    db.run("BEGIN;");
    const data = trainingRows(config, variant, datasets);
    for (const table of tables) {
      const statement = db.prepare(
        `INSERT INTO "${databaseIdentifier(config, table.name)}" VALUES (${table.fields.map(() => "?").join(",")})`,
      );
      try {
        for (const row of data[table.name]) statement.run(row);
      } catch (error) {
        throw new Error(`${databaseIdentifier(config, table.name)}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        statement.free();
      }
    }
    db.run("COMMIT;");
    db.run("PRAGMA query_only = ON;");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export type TrainingValidationSql = Record<string, Partial<Pick<Task, "solution" | "example">>>;

export function validateTrainingDatabase(SQL: SqlJsStatic, config: TrainingDatabase, lessonSql?: TrainingValidationSql,
  datasets?: TrainingRows[]) {
  const renamed = Object.keys(config.names).length > 0;
  for (let variant = 0; variant < DATASET_COUNT; variant++) {
    const db = buildDatabase(SQL, variant, config, datasets);
    try {
      const original = renamed ? buildDatabase(SQL, variant, { ...config, names: {} }, datasets) : db;
      try {
        for (const task of tasks) {
          const stored = lessonSql?.[task.id];
          for (const sql of [stored?.solution ?? task.solution, stored?.example ?? task.example]) {
            const expected = executeQuery(original, sql);
            const actual = renamed ? executeQuery(db, trainingSql(sql, config)) : expected;
            if (!compareResults(actual, expected, task.ordered).passed) {
              throw new Error(`Проверьте имена в задании «${task.title}».`);
            }
          }
        }
      } finally {
        if (renamed) original.close();
      }
    } finally {
      db.close();
    }
  }
}

function leadingSql(sql: string): string {
  // Only classify the leading token. SQLite itself parses the statement,
  // so semicolons inside strings/comments are handled by its real parser.
  return sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, "").trim();
}

export function executeQuery(db: Database, sql: string): QueryResult {
  if (!sql.trim()) throw new Error("Напишите SQL-запрос перед запуском.");
  if (sql.length > MAX_QUERY_LENGTH)
    throw new Error("Запрос слишком длинный. Максимум — 20 000 символов.");
  if (!/^(SELECT|WITH)\b/i.test(leadingSql(sql))) {
    throw new Error(
      "В практикуме доступны запросы SELECT и WITH. Учебная база защищена от изменений.",
    );
  }
  const started = performance.now();
  const iterator = db.iterateStatements(sql);
  const first = iterator.next();
  if (first.done || !first.value) throw new Error("Не найден SQL-запрос.");
  const statement = first.value;
  try {
    const columns = statement.getColumnNames();
    if (!columns.length)
      throw new Error("Запрос должен возвращать таблицу данных.");
    const rows: Cell[][] = [];
    let truncated = false;
    while (statement.step()) {
      if (rows.length >= MAX_ROWS) {
        truncated = true;
        break;
      }
      rows.push(
        statement
          .get()
          .map((value) =>
            value instanceof Uint8Array ? "[BLOB]" : value,
          ) as Cell[],
      );
    }
    const next = iterator.next();
    if (!next.done) {
      next.value.free();
      throw new Error(
        "Запускайте один запрос за раз. Удалите второй SQL-запрос.",
      );
    }
    return {
      columns,
      rows,
      truncated,
      elapsed: Math.round((performance.now() - started) * 10) / 10,
    };
  } finally {
    statement.free();
  }
}

function rowKey(row: Cell[]) {
  return JSON.stringify(
    row.map((value) =>
      typeof value === "number" ? Math.round(value * 1e6) / 1e6 : value,
    ),
  );
}

function comparison(passed: boolean, key: CheckFeedback["key"], counts?: CheckFeedback["counts"]) {
  return { passed, feedback: { key, counts }, message: formatCheckFeedback(checkFeedbackNames[key], counts) };
}

export function compareResults(
  actual: QueryResult,
  expected: QueryResult,
  ordered = false,
) {
  if (actual.truncated)
    return comparison(false, "practice.feedbackLimit");
  if (actual.columns.length !== expected.columns.length)
    return comparison(false, "practice.feedbackColumns", { expected: expected.columns.length, actual: actual.columns.length });
  if (actual.rows.length !== expected.rows.length)
    return comparison(false, "practice.feedbackRows", { expected: expected.rows.length, actual: actual.rows.length });
  const received = actual.rows.map(rowKey);
  const target = expected.rows.map(rowKey);
  if (!ordered) {
    received.sort();
    target.sort();
  }
  const passed = received.every((value, i) => value === target[i]);
  if (passed) return comparison(true, "practice.feedbackMatch");
  return comparison(false, ordered ? "practice.feedbackOrder" : "practice.feedbackValues");
}

export function gradeQuery(
  SQL: SqlJsStatic,
  taskId: string,
  sql: string,
  config = defaultTrainingDatabase,
  referenceSql?: string,
  datasets?: TrainingRows[],
): GradeResult {
  const task = getTask(taskId);
  if (!task) throw new Error("Задание не найдено.");
  const checks: Check[] = [];
  let result: QueryResult | undefined;
  const labels = ["Учебная база", "Другие данные", "Граничные случаи"];
  const solution = trainingSql(referenceSql ?? task.solution, config);
  for (let variant = 0; variant < DATASET_COUNT; variant++) {
    const db = buildDatabase(SQL, variant, config, datasets);
    try {
      const actual = executeQuery(db, sql);
      const expected = executeQuery(db, solution);
      if (variant === 0) result = actual;
      const outcome = compareResults(actual, expected, task.ordered);
      checks.push({
        label: labels[variant] ?? `Дополнительный набор ${variant}`,
        ...(variant === 0 || outcome.passed ? outcome : comparison(false, "practice.feedbackOtherData")),
      });
    } finally {
      db.close();
    }
  }
  return {
    passed: checks.every((check) => check.passed),
    checks,
    result: result!,
  };
}

export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("no such column:"))
    return (
      "Не найден столбец «" +
      message.split("no such column:")[1].trim() +
      "». Проверьте его имя в схеме базы."
    );
  if (message.includes("no such table:"))
    return (
      "Не найдена таблица «" +
      message.split("no such table:")[1].trim() +
      "». Доступные таблицы показаны в схеме."
    );
  if (message.includes("ambiguous column name:"))
    return (
      "Неоднозначный столбец: " +
      message.split("ambiguous column name:")[1].trim() +
      ". Укажите таблицу или её псевдоним."
    );
  if (message.includes("readonly"))
    return "Учебная база доступна только для чтения. Используйте SELECT или WITH.";
  if (message.includes("incomplete input"))
    return "Запрос не завершён. Проверьте список столбцов, условия и закрывающие скобки.";
  if (message.includes("syntax error"))
    return (
      "Ошибка синтаксиса SQL: " +
      message +
      ". Проверьте запятые, кавычки и порядок команд."
    );
  return message;
}
