import assert from "node:assert/strict";
import { test } from "node:test";
import { getMistakeReviewEntries } from "../app/history/mistake-review";
import { emptyProgress, emptyStudy, recordAttempt, type HistoryEntry } from "../app/lib/sql/progress";

const date = "2026-12-02T10:00:00.000Z";

function attempt(id: string, taskId: string, changes: Partial<HistoryEntry> = {}): HistoryEntry {
  return { id, taskId, sql: "SELECT 1;", action: "check", success: false, rows: 1, elapsed: 2, date, ...changes };
}

test("mistake review shows one failed check for each known unfinished task and ignores runs", () => {
  const latest = attempt("latest-check", "first-query", {
    sql: "SELECT name FROM products;",
    error: "В результате меньше столбцов, чем ожидается.",
  });
  const state = {
    progress: { "premium-products": { ...emptyProgress, solvedAt: date } },
    history: [
      attempt("later-run", "first-query", { action: "run", success: true, date: "2026-12-02T10:02:00.000Z" }),
      attempt("only-run", "top-prices", { action: "run" }),
      attempt("unknown-check", "unknown-task"),
      attempt("solved-check", "premium-products"),
      latest,
      attempt("older-check", "first-query", { date: "2026-12-02T09:59:00.000Z" }),
    ],
  };

  assert.deepEqual(getMistakeReviewEntries(state), [latest]);
});

test("mistake review uses chronological dates and a later passed check suppresses a failure", () => {
  const older = attempt("older", "first-query", { date: "2026-12-02T12:00:00+03:00" });
  const newer = attempt("newer", "top-prices");
  const state = {
    progress: {},
    history: [
      older,
      attempt("failed", "premium-products", { date: "2026-12-02T11:00:00+02:00" }),
      newer,
      attempt("passed", "premium-products", { date: "2026-12-02T10:01:00.000Z", success: true }),
    ],
  };
  const originalHistory = state.history.slice();

  assert.deepEqual(getMistakeReviewEntries(state), [newer, older]);
  assert.deepEqual(state.history, originalHistory);
});

test("mistake review uses newest-first history order for equal timestamps", () => {
  const latest = attempt("latest", "first-query");
  const other = attempt("other", "top-prices");
  const state = [attempt("older", "first-query"), other, latest].reduce(recordAttempt, emptyStudy);

  assert.deepEqual(getMistakeReviewEntries(state), [latest, other]);
});

test("mistake review only uses checks retained in the bounded history", () => {
  const withMistake = recordAttempt(emptyStudy, attempt("evicted", "first-query"));
  const runs = Array.from({ length: 100 }, (_, index) => attempt(`run-${index}`, "first-query", { action: "run" }));
  const state = runs.reduce(recordAttempt, withMistake);

  assert.deepEqual(getMistakeReviewEntries(state), []);
});
