import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/app/components/sql/ui";
import {
  generateExercise, generationDifficulties, getAdminGenerationSchema,
  type GeneratedExercise, type GenerationDifficulty,
} from "@/app/lib/sql/admin-content-generation";
import { SqlClient } from "@/app/lib/sql/client";
import type { Task } from "@/app/lib/sql/course";
import { MAX_QUERY_LENGTH } from "@/app/lib/sql/engine";
import { reloadTrainingDatabase, useTrainingDatabase } from "@/app/lib/sql/training-database-store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import { MAX_ASSISTANT_TOPIC_LENGTH } from "@/supabase/functions/_shared/sql-assistant-limits.mjs";
import styles from "./practice-content-editor.module.css";

const difficultyByTask: Record<Task["difficulty"], GenerationDifficulty> = {
  Начальный: "easy",
  Средний: "medium",
  Продвинутый: "hard",
};

type SqlCheck = { revision: string | null } & (
  | { status: "loading" }
  | { status: "ready"; rows: number; columns: number; truncated: boolean }
  | { status: "error"; message: string }
);

export default function ExerciseGenerator({ initialTopic, taskDifficulty }: {
  initialTopic: string;
  taskDifficulty?: Task["difficulty"];
}) {
  const id = useId();
  const { config, revision, status: databaseStatus } = useTrainingDatabase();
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState(initialTopic);
  const [difficulty, setDifficulty] = useState<GenerationDifficulty>(taskDifficulty ? difficultyByTask[taskDifficulty] : "easy");
  const [draft, setDraft] = useState<GeneratedExercise | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [check, setCheck] = useState<SqlCheck | null>(null);
  const [copyStatus, setCopyStatus] = useState<"ready" | "error" | null>(null);
  const generationRequest = useRef<AbortController | null>(null);
  const checkWorker = useRef<SqlClient | null>(null);
  const databaseReady = databaseStatus === "ready";
  const activeCheck = databaseReady && check?.revision === revision ? check : null;
  const checking = activeCheck?.status === "loading";
  const hintFields = draft?.hints.length ? draft.hints : [""];

  useEffect(() => () => {
    const request = generationRequest.current;
    const worker = checkWorker.current;
    generationRequest.current = null;
    checkWorker.current = null;
    request?.abort();
    worker?.destroy();
  }, []);

  function cancelCheck() {
    const worker = checkWorker.current;
    checkWorker.current = null;
    worker?.destroy();
    setCheck(null);
  }

  function close() {
    const request = generationRequest.current;
    generationRequest.current = null;
    request?.abort();
    setGenerating(false);
    if (checkWorker.current) cancelCheck();
    setOpen(false);
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const requestedTopic = topic.trim();
    if (!databaseReady || generationRequest.current || checking || !requestedTopic) return;
    if (requestedTopic.length > MAX_ASSISTANT_TOPIC_LENGTH) {
      setGenerationError(`Введите тему длиной до ${MAX_ASSISTANT_TOPIC_LENGTH} символов.`);
      return;
    }
    const request = new AbortController();
    generationRequest.current = request;
    setGenerating(true);
    setGenerationError("");
    try {
      const next = await generateExercise({ topic: requestedTopic, difficulty, schema: getAdminGenerationSchema(config) }, request.signal);
      if (request.signal.aborted) return;
      cancelCheck();
      setCopyStatus(null);
      setDraft(next);
    } catch (error) {
      if (!request.signal.aborted) {
        setGenerationError(error instanceof Error ? error.message : "Не удалось сгенерировать упражнение.");
      }
    } finally {
      if (generationRequest.current === request) {
        generationRequest.current = null;
        setGenerating(false);
      }
    }
  }

  async function checkSql() {
    if (!draft?.solutionSql.trim() || !databaseReady || generating || checking) return;
    cancelCheck();
    const worker = new SqlClient();
    checkWorker.current = worker;
    setCheck({ revision, status: "loading" });
    try {
      const output = await worker.run(draft.solutionSql, config);
      if (checkWorker.current === worker) {
        setCheck({ revision, status: "ready", rows: output.rows.length, columns: output.columns.length, truncated: output.truncated });
      }
    } catch (error) {
      if (checkWorker.current === worker) {
        setCheck({ revision, status: "error", message: error instanceof Error ? error.message : "Не удалось выполнить SQL." });
      }
    } finally {
      worker.destroy();
      if (checkWorker.current === worker) checkWorker.current = null;
    }
  }

  function updateDraft(change: Partial<GeneratedExercise>) {
    if (change.solutionSql !== undefined) cancelCheck();
    setCopyStatus(null);
    setDraft((current) => current && { ...current, ...change });
  }

  async function copyDraft() {
    if (!draft) return;
    setCopyStatus(null);
    const parts = [
      `Условие\n${draft.statement}`,
      `Подсказки\n${draft.hints.map((hint, index) => `${index + 1}. ${hint}`).join("\n")}`,
      `SQL-решение\n${draft.solutionSql}`,
      `Объяснение\n${draft.explanation}`,
    ];
    try {
      await navigator.clipboard.writeText(parts.join("\n\n"));
      setCopyStatus("ready");
    } catch {
      setCopyStatus("error");
    }
  }

  return (
    <>
      <button type="button" className="button button-secondary" onClick={() => setOpen(true)}>
        Сгенерировать упражнение
      </button>
      {open && (
        <Modal title="Черновик упражнения" onClose={close}>
          {!cloudEnabled && <p>В локальном деморежиме генерация упражнений недоступна.</p>}
          {cloudEnabled && <div className={styles.exercise}>
            <form className={styles.generationForm} onSubmit={generate}>
              <div className={styles.generationFields}>
                <div className={styles.field}>
                  <label htmlFor={`${id}-topic`}>Тема</label>
                  <input id={`${id}-topic`} value={topic} required disabled={generating} maxLength={MAX_ASSISTANT_TOPIC_LENGTH}
                    onChange={(event) => { setTopic(event.target.value); setGenerationError(""); }} />
                </div>
                <div className={styles.field}>
                  <label htmlFor={`${id}-difficulty`}>Сложность</label>
                  <select id={`${id}-difficulty`} value={difficulty} disabled={generating}
                    onChange={(event) => { setDifficulty(event.target.value as GenerationDifficulty); setGenerationError(""); }}>
                    {generationDifficulties.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
              </div>
              <div className={styles.exerciseActions}>
                <button type="submit" className="button button-primary"
                  disabled={!databaseReady || generating || checking || !topic.trim()}>
                  {generating ? "Генерируем…" : generationError ? "Повторить генерацию" : "Сгенерировать"}
                </button>
              </div>
            </form>
            {databaseStatus === "loading" && <p role="status">Загружаем учебную базу…</p>}
            {databaseStatus === "error" && (
              <div className={styles.exerciseActions}>
                <p role="alert" className={styles.exerciseError}>Не удалось загрузить учебную базу.</p>
                <button type="button" className="button button-secondary" onClick={() => void reloadTrainingDatabase()}>
                  Повторить загрузку базы
                </button>
              </div>
            )}
            {generating && <p role="status">Генерируем черновик упражнения…</p>}
            {generationError && <p role="alert" className={styles.exerciseError}>{generationError}</p>}
            {draft && (
              <section className={styles.exerciseDraft} aria-label="Редактируемый черновик упражнения">
                <div className={styles.field}>
                  <label htmlFor={`${id}-statement`}>Условие</label>
                  <textarea id={`${id}-statement`} rows={4} value={draft.statement} disabled={generating}
                    onChange={(event) => updateDraft({ statement: event.target.value })} />
                </div>
                {hintFields.map((hint, index) => (
                  <div className={styles.field} key={index}>
                    <label htmlFor={`${id}-hint-${index}`}>Подсказка {index + 1}</label>
                    <textarea id={`${id}-hint-${index}`} rows={2} value={hint} disabled={generating}
                      onChange={(event) => updateDraft({ hints: hintFields.map((value, position) => position === index ? event.target.value : value) })} />
                  </div>
                ))}
                <div className={styles.field}>
                  <label htmlFor={`${id}-solution`}>SQL-решение</label>
                  <textarea id={`${id}-solution`} rows={5} value={draft.solutionSql} disabled={generating}
                    maxLength={MAX_QUERY_LENGTH} spellCheck={false} className={styles.sql}
                    onChange={(event) => updateDraft({ solutionSql: event.target.value })} />
                </div>
                <div className={styles.field}>
                  <label htmlFor={`${id}-explanation`}>Объяснение</label>
                  <textarea id={`${id}-explanation`} rows={3} value={draft.explanation} disabled={generating}
                    onChange={(event) => updateDraft({ explanation: event.target.value })} />
                </div>
                <div className={styles.exerciseActions}>
                  <button type="button" className="button button-secondary" onClick={() => void checkSql()}
                    disabled={!databaseReady || generating || checking || !draft.solutionSql.trim()}>
                    {checking ? "Проверяем SQL…" : "Проверить SQL"}
                  </button>
                  <button type="button" className="button button-secondary" disabled={generating} onClick={() => void copyDraft()}>
                    Скопировать черновик
                  </button>
                </div>
                {checking && <p role="status">Выполняем запрос в учебной базе…</p>}
                {activeCheck?.status === "ready" && (
                  <p role="status">SQL выполнен в учебной базе. Столбцов: {activeCheck.columns}.
                    {activeCheck.truncated ? ` Показаны первые ${activeCheck.rows} строк.` : ` Строк: ${activeCheck.rows}.`}</p>
                )}
                {activeCheck?.status === "error" && <p role="alert" className={styles.exerciseError}>{activeCheck.message}</p>}
                {copyStatus === "ready" && <p role="status">Черновик скопирован.</p>}
                {copyStatus === "error" && (
                  <p role="alert" className={styles.exerciseError}>Не удалось скопировать черновик. Скопируйте нужные поля вручную.</p>
                )}
              </section>
            )}
          </div>}
        </Modal>
      )}
    </>
  );
}
