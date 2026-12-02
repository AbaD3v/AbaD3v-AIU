import { lessonFieldKey } from "@/app/lib/site-names/practice-lesson";
import { refreshCloudNames, useNamesLoadStatus, useSiteNames } from "@/app/lib/site-names/store";
import {
  generateQuiz,
  generationDifficulties,
  getAdminGenerationSchema,
  type GeneratedQuizQuestion,
  type GenerationDifficulty,
} from "@/app/lib/sql/admin-content-generation";
import type { Task } from "@/app/lib/sql/course";
import { trainingTask, type TrainingDatabase } from "@/app/lib/sql/training-database";
import { reloadTrainingDatabase, useTrainingDatabase } from "@/app/lib/sql/training-database-store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import {
  MAX_ASSISTANT_TASK_TEXT_LENGTH,
  MAX_ASSISTANT_TOPIC_LENGTH,
  MAX_QUIZ_GENERATION_COUNT,
} from "@/supabase/functions/_shared/sql-assistant-limits.mjs";
import { useEffect, useId, useRef, useState } from "react";
import QuizQuestionFields from "./quiz-question-fields";
import styles from "./quiz-editor.module.css";

type Candidate = {
  number: number;
  question: GeneratedQuizQuestion;
  selected: boolean;
};

function quizTaskText(title: string, { requirement, description, theory }: Task) {
  if (requirement.length > MAX_ASSISTANT_TASK_TEXT_LENGTH) {
    throw new Error("Условие слишком длинное для генерации вопросов. Сократите его в материалах задания.");
  }
  const titleBudget = Math.max(0, MAX_ASSISTANT_TASK_TEXT_LENGTH - requirement.length - 1);
  let text = [title.slice(0, titleBudget), requirement].filter(Boolean).join("\n");
  for (const detail of [description, theory]) {
    if (text.length + 1 + detail.length <= MAX_ASSISTANT_TASK_TEXT_LENGTH) text += `\n${detail}`;
  }
  return text;
}

export default function QuizGeneration({ task, saving, canEdit, onAppend }: {
  task: Task;
  saving: boolean;
  canEdit: boolean;
  onAppend: (questions: GeneratedQuizQuestion[]) => void;
}) {
  const database = useTrainingDatabase();
  const namesStatus = useNamesLoadStatus();
  return (
    <div id="quiz-generation" className={styles.generation}>
      <h3>Генерация вопросов</h3>
      {!cloudEnabled ? <p>В локальном деморежиме генерация вопросов недоступна.</p> : (
        <>
          {database.status === "loading" && <p role="status">Загружаем учебную базу…</p>}
          {database.status === "error" && (
            <div className={styles.problem} role="alert">
              <p>Не удалось загрузить учебную базу.</p>
              <button type="button" className="button button-secondary" onClick={() => void reloadTrainingDatabase()}>
                Повторить загрузку базы
              </button>
            </div>
          )}
          {namesStatus === "loading" && <p role="status">Загружаем материалы задания…</p>}
          {namesStatus === "error" && (
            <div className={styles.problem} role="alert">
              <p>Не удалось загрузить материалы задания.</p>
              <button type="button" className="button button-secondary" onClick={() => void refreshCloudNames()}>
                Повторить загрузку материалов
              </button>
            </div>
          )}
          {database.status === "ready" && (
            <GenerationForm key={database.revision ?? "default"} task={task} config={database.config}
              saving={saving} canEdit={canEdit} contextReady={namesStatus === "ready"} onAppend={onAppend} />
          )}
        </>
      )}
    </div>
  );
}

function GenerationForm({ task, config, saving, canEdit, contextReady, onAppend }: {
  task: Task;
  config: TrainingDatabase;
  saving: boolean;
  canEdit: boolean;
  contextReady: boolean;
  onAppend: (questions: GeneratedQuizQuestion[]) => void;
}) {
  const name = useSiteNames();
  const prefix = useId();
  const topics = task.tags.map((_, index) => name(lessonFieldKey(task.id, `tag.${index + 1}`)))
    .filter((topic) => topic.length <= MAX_ASSISTANT_TOPIC_LENGTH);
  const [topicInput, setTopicInput] = useState<string | null>(null);
  const topic = topicInput ?? topics[0] ?? "";
  const [difficulty, setDifficulty] = useState<GenerationDifficulty>("easy");
  const [count, setCount] = useState("3");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [appendError, setAppendError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const selected = candidates.filter((candidate) => candidate.selected);
  const generationDisabled = loading || saving || !canEdit || !contextReady;

  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current || generationDisabled) return;
    const questionCount = Number(count);
    const requestedTopic = topic.trim();
    if (!requestedTopic || requestedTopic.length > MAX_ASSISTANT_TOPIC_LENGTH) {
      setRequestError(`Введите тему длиной до ${MAX_ASSISTANT_TOPIC_LENGTH} символов.`);
      return;
    }
    if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > MAX_QUIZ_GENERATION_COUNT) {
      setRequestError(`Укажите от 1 до ${MAX_QUIZ_GENERATION_COUNT} вопросов.`);
      return;
    }

    const pending = new AbortController();
    request.current = pending;
    setLoading(true);
    setRequestError("");
    setAppendError("");
    setNotice("");
    try {
      const lesson = trainingTask({
        ...task,
        description: name(lessonFieldKey(task.id, "description")),
        requirement: name(lessonFieldKey(task.id, "requirement")),
        theory: name(lessonFieldKey(task.id, "theory")),
      }, config);
      const questions = await generateQuiz({
        taskId: task.id,
        taskText: quizTaskText(name(`task.${task.id}`), lesson),
        schema: getAdminGenerationSchema(config),
        topic: requestedTopic,
        difficulty,
        count: questionCount,
      }, pending.signal);
      if (pending.signal.aborted) return;
      setCandidates(questions.map((question, index) => ({ number: index + 1, question, selected: true })));
      setNotice(`Получено вопросов: ${questions.length}.`);
    } catch (error) {
      if (!pending.signal.aborted) {
        setRequestError(error instanceof Error ? error.message : "Не удалось сгенерировать вопросы.");
      }
    } finally {
      request.current = null;
      if (!pending.signal.aborted) setLoading(false);
    }
  }

  function updateCandidate(number: number, patch: Partial<Pick<Candidate, "question" | "selected">>) {
    setAppendError("");
    setCandidates((current) => current.map((candidate) => candidate.number === number
      ? { ...candidate, ...patch } : candidate));
  }

  function appendSelected() {
    if (!selected.length || request.current || saving || !canEdit) return;
    setAppendError("");
    try {
      onAppend(selected.map(({ question }) => question));
      setCandidates((current) => current.filter((candidate) => !candidate.selected));
      setNotice(`Добавлено в черновик: ${selected.length}.`);
    } catch (error) {
      setAppendError(error instanceof Error ? error.message : "Не удалось добавить вопросы в черновик.");
    }
  }

  return (
    <>
      <form className={styles.generationForm} onSubmit={(event) => { event.preventDefault(); void generate(); }}>
        <fieldset className={styles.generationInputs} disabled={generationDisabled}>
          <label className={styles.field}>
            Тема
            <input value={topic} onChange={(event) => setTopicInput(event.target.value)}
              list={`${prefix}-topics`} maxLength={MAX_ASSISTANT_TOPIC_LENGTH} required />
            <datalist id={`${prefix}-topics`}>
              {[...new Set(topics)].map((item) => <option key={item} value={item} />)}
            </datalist>
          </label>
          <div className={styles.field}>
            <label htmlFor={`${prefix}-difficulty`}>Сложность</label>
            <select id={`${prefix}-difficulty`} value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as GenerationDifficulty)}>
              {generationDifficulties.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <label className={styles.field}>
            Количество вопросов
            <input type="number" value={count} onChange={(event) => setCount(event.target.value)}
              min={1} max={MAX_QUIZ_GENERATION_COUNT} step={1} required />
          </label>
        </fieldset>
        <div className={styles.actions}>
          <button type="submit" className="button button-secondary" disabled={generationDisabled}>
            {requestError ? "Повторить" : candidates.length ? "Сгенерировать заново" : "Сгенерировать"}
          </button>
          {loading && <p role="status">Генерируем вопросы…</p>}
        </div>
        {requestError && <p className={styles.problem} role="alert">{requestError}</p>}
      </form>
      {candidates.length > 0 && (
        <section className={styles.generationPreview} aria-labelledby={`${prefix}-preview`}>
          <h4 id={`${prefix}-preview`}>Предпросмотр вопросов</h4>
          {candidates.map((candidate) => (
            <fieldset key={candidate.number} className={styles.generationCard} disabled={loading || saving || !canEdit}>
              <legend>Вопрос {candidate.number}</legend>
              <label className={styles.candidateSelection}>
                <input type="checkbox" checked={candidate.selected}
                  onChange={(event) => updateCandidate(candidate.number, { selected: event.target.checked })} />
                Добавить вопрос {candidate.number}
              </label>
              <QuizQuestionFields question={candidate.question} radioGroup={`${prefix}-answer-${candidate.number}`}
                onChange={(patch) => updateCandidate(candidate.number, { question: { ...candidate.question, ...patch } })} />
            </fieldset>
          ))}
          {appendError && <p className={styles.problem} role="alert">{appendError}</p>}
          <div className={styles.actions}>
            <button type="button" className="button button-primary" onClick={appendSelected}
              disabled={!selected.length || loading || saving || !canEdit}>
              Добавить выбранные вопросы
            </button>
          </div>
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );
}
