import type { SqlJsStatic } from "sql.js";
import {
  buildDatabase,
  executeQuery,
  gradeQuery,
  friendlyError,
  validateTrainingDatabase,
  type TrainingValidationSql,
} from "./engine";
import { defaultTrainingDatabase, parseTrainingDatabase, type TrainingRows } from "./training-database";

declare function importScripts(...urls: string[]): void;
declare const initSqlJs: (config: {
  locateFile: (file: string) => string;
}) => Promise<SqlJsStatic>;
importScripts("/sql/sql-wasm.js");
const ready = initSqlJs({ locateFile: (file) => "/sql/" + file });

self.onmessage = async (
  event: MessageEvent<{
    id: number;
    type: "init" | "run" | "grade" | "validate-database";
    sql?: string;
    taskId?: string;
    database?: unknown;
    referenceSql?: string;
    lessonSql?: TrainingValidationSql;
    datasets?: TrainingRows[];
  }>,
) => {
  const { id, type, sql = "", taskId = "", datasets } = event.data;
  try {
    const SQL = await ready;
    if (type === "init") {
      self.postMessage({ id, data: true });
      return;
    }
    const config = event.data.database === undefined
      ? defaultTrainingDatabase
      : parseTrainingDatabase(event.data.database, datasets?.[0]);
    if (type === "validate-database") {
      validateTrainingDatabase(SQL, config, event.data.lessonSql, datasets);
      self.postMessage({ id, data: true });
      return;
    }
    if (type === "grade") {
      self.postMessage({ id, data: gradeQuery(SQL, taskId, sql, config, event.data.referenceSql, datasets) });
      return;
    }
    const db = buildDatabase(SQL, 0, config, datasets);
    try {
      self.postMessage({ id, data: executeQuery(db, sql) });
    } finally {
      db.close();
    }
  } catch (error) {
    self.postMessage({ id, error: friendlyError(error) });
  }
};
