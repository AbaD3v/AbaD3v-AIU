import { lessonFieldKey } from "@/app/lib/site-names/practice-lesson";
import { useSiteNames } from "@/app/lib/site-names/store";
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
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import QuizQuestionFields from "./quiz-question-fields";
import styles from "./quiz-editor.module.css";

type Candidate = {
  number: number;
  question: GeneratedQuizQuestion;
  selected: boolean;
};

export default function QuizGeneration({ task, saving, canEdit, onAppend }: {
  task: Task;
  saving: boolean;
  canEdit: boolean;
  onAppend: (questions: GeneratedQuizQuestion[]) => void;
}) {
  const database = useTrainingDatabase();
  return (
    <div id="quiz-generation" className={styles.generation}>
      <h3>Генерация вопросов</h3>
      {database.status === "loading" && <p role="status">Загружаем учебную базу…</p>}
      {database.status === "error" && (
        <div className={styles.problem} role="alert">
          <p>Не удалось загрузить учебную базу.</p>
          <button type="button" className="button button-secondary" onClick={() => void reloadTrainingDatabase()}>
            Повторить загрузку
          </button>
        </div>
      )}
      {database.status === "ready" && (
        <GenerationForm key={database.revision ?? "default"} task={task} config={database.config}
          saving={saving} canEdit={canEdit} onAppend={onAppend} />
      )}
    </div>
  );
}

function GenerationForm({ task, config, saving, canEdit, onAppend }: {
  task: Task;
  config: TrainingDatabase;
  saving: boolean;
  canEdit: boolean;
  onAppend: (questions: GeneratedQuizQuestion[]) => void;
}) {
  const name = useSiteNames();
  const prefix = useId();
  const topics = task.tags.map((_, index) => name(lessonFieldKey(task.id, `tag.${index + 1}`)));
  const [topic, setTopic] = useState(topics[0] ?? "");
  const [difficulty, setDifficulty] = useState<GenerationDifficulty>("easy");
  const [count, setCount] = useState("3");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [appendError, setAppendError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const selected = candidates.filter((candidate) => candidate.selected);

  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current || saving || !canEdit) return;
    const questionCount = Number(count);
    if (!topic.trim() || !Number.isSafeInteger(questionCount) || questionCount < 1) {
      setRequestError("Введите тему и укажите целое положительное количество вопросов.");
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
        taskText: [name(`task.${task.id}`), lesson.description, lesson.requirement, lesson.theory].join("\n"),
        schema: getAdminGenerationSchema(config),
        topic: topic.trim(),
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
        <fieldset className={styles.generationInputs} disabled={loading || saving || !canEdit}>
          <label className={styles.field}>
            Тема
            <input value={topic} onChange={(event) => setTopic(event.target.value)}
              list={`${prefix}-topics`} required />
            <datalist id={`${prefix}-topics`}>
              {[...new Set(topics)].map((item) => <option key={item} value={item} />)}
            </datalist>
          </label>
          <label className={styles.field}>
            Сложность
            <span className={styles.selectControl}>
              <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as GenerationDifficulty)}>
                {generationDifficulties.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
          <label className={styles.field}>
            Количество вопросов
            <input type="number" value={count} onChange={(event) => setCount(event.target.value)}
              min={1} step={1} required />
          </label>
        </fieldset>
        <div className={styles.actions}>
          <button type="submit" className="button button-secondary" disabled={loading || saving || !canEdit}>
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
            <fieldset key={candidate.number} className={styles.generationCard} disabled={loading || saving || !canEdit}
              aria-labelledby={`${prefix}-question-${candidate.number}`}>
              <p id={`${prefix}-question-${candidate.number}`} className={styles.questionTitle}>Вопрос {candidate.number}</p>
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
