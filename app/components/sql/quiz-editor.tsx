"use client";

import { useSiteNames } from "@/app/lib/site-names/store";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronRight, Eye, Plus, Search, Trash2 } from "lucide-react";
import { modules, tasks, type Task } from "@/app/lib/sql/course";
import {
  refreshCloudQuestions,
  saveQuizQuestions,
  useQuizLoadStatus,
  useQuizQuestions,
  type QuizQuestion,
} from "@/app/lib/sql/quiz";
import quizStyles from "@/app/quiz/quiz.module.css";
import styles from "./quiz-editor.module.css";

type Drafts = Partial<Record<string, QuizQuestion[]>>;
type SaveResult = { errors: string[] } | { notice: string };

const draftPrefix = "codeproof.quiz-draft.v1.";
const draftKey = (adminId: string, taskId: string) =>
  `${draftPrefix}${adminId}.${taskId}`;
const draftFallbacks = new Map<string, QuizQuestion[] | null>();
const adminsWithDrafts = new Set<string>();

function isDraftQuestion(value: unknown): value is QuizQuestion {
  if (!value || typeof value !== "object") return false;
  const question = value as Partial<QuizQuestion>;
  return (
    typeof question.id === "string" &&
    typeof question.prompt === "string" &&
    Array.isArray(question.options) &&
    question.options.every((option) => typeof option === "string") &&
    Number.isInteger(question.correctIndex) &&
    typeof question.explanation === "string"
  );
}

function readDrafts(adminId: string): Drafts {
  const drafts: Drafts = {};
  if (typeof window === "undefined") return drafts;
  for (const { id } of tasks) {
    const key = draftKey(adminId, id);
    const fallback = draftFallbacks.get(key);
    if (fallback !== undefined) {
      if (fallback !== null) drafts[id] = fallback;
      continue;
    }
    try {
      const raw = window.sessionStorage.getItem(key);
      if (raw === null) continue;
      const value: unknown = JSON.parse(raw);
      if (Array.isArray(value) && value.every(isDraftQuestion)) {
        drafts[id] = value;
      }
    } catch {
      // Skip unreadable storage entries without discarding the remaining drafts.
    }
  }
  return drafts;
}

function writeDraft(adminId: string, taskId: string, questions: QuizQuestion[] | null) {
  const key = draftKey(adminId, taskId);
  try {
    if (questions === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(questions));
    draftFallbacks.delete(key);
  } catch {
    draftFallbacks.set(key, questions);
  }
}

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

// Keep warning after client-side navigation away from the editor.
function updateUnloadWarning(adminId: string, hasDrafts: boolean) {
  if (hasDrafts) adminsWithDrafts.add(adminId);
  else adminsWithDrafts.delete(adminId);
  if (adminsWithDrafts.size) window.addEventListener("beforeunload", warnBeforeUnload);
  else window.removeEventListener("beforeunload", warnBeforeUnload);
}

export default function QuizEditor({ adminId }: { adminId: string }) {
  const name = useSiteNames();
  const [task, setTask] = useState(tasks[0]);
  const taskId = task.id;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const savedQuestions = useQuizQuestions(taskId);
  const loadStatus = useQuizLoadStatus(taskId);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState(() => readDrafts(adminId));
  const [saveResults, setSaveResults] = useState<Partial<Record<string, SaveResult>>>({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const draft = drafts[taskId];
  const questions = draft ?? savedQuestions;
  const question = questions.find((item) => item.id === selectedId) ?? questions[0];
  const hasDrafts = Object.keys(drafts).length > 0;
  const saveResult = saveResults[taskId];
  const canEdit = loadStatus === "ready" || draft !== undefined;
  const taskTitle = name(`task.${taskId}`);
  const quizTitle = name(`quiz.title.${taskId}`);

  useEffect(() => {
    updateUnloadWarning(adminId, hasDrafts);
  }, [adminId, hasDrafts]);

  function updateDraft(questions: QuizQuestion[] | null) {
    writeDraft(adminId, taskId, questions);
    setDrafts((current) => {
      const next = { ...current };
      if (questions === null) delete next[taskId];
      else next[taskId] = questions;
      return next;
    });
  }

  function edit(next: QuizQuestion[]) {
    const matchesPublished = loadStatus === "ready" && JSON.stringify(next) === JSON.stringify(savedQuestions);
    updateDraft(matchesPublished ? null : next);
    setSaveResults((current) => ({ ...current, [taskId]: undefined }));
  }

  function updateQuestion(id: string, patch: Partial<QuizQuestion>) {
    edit(questions.map((question) => question.id === id ? { ...question, ...patch } : question));
  }

  function addQuestion() {
    const next: QuizQuestion = {
      id: crypto.randomUUID(), prompt: "", options: ["", ""], correctIndex: -1, explanation: "",
    };
    edit([...questions, next]);
    setSelectedId(next.id);
    requestAnimationFrame(() => promptInput.current?.focus());
  }

  function removeQuestion(id: string) {
    const index = questions.findIndex((item) => item.id === id);
    const remaining = questions.filter((item) => item.id !== id);
    edit(remaining);
    setSelectedId(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
  }

  async function save() {
    if (saving || loadStatus !== "ready" || draft === undefined) return;
    const normalized = questions.map((question) => ({
      ...question,
      prompt: question.prompt.trim(),
      options: question.options.map((option) => option.trim()),
      explanation: question.explanation.trim(),
    }));
    const errors: string[] = [];
    let firstInvalidId: string | undefined;
    normalized.forEach((question, index) => {
      const prefix = `Вопрос ${index + 1}: `;
      if (!question.prompt) errors.push(prefix + "введите текст вопроса.");
      if (question.options.length < 2 || question.options.some((option) => !option))
        errors.push(prefix + "нужно минимум два непустых варианта ответа.");
      if (new Set(question.options.map((option) => option.toLocaleLowerCase("ru"))).size !== question.options.length)
        errors.push(prefix + "варианты ответа должны различаться.");
      if (!Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex >= question.options.length)
        errors.push(prefix + "выберите один правильный ответ.");
      if (errors.length && firstInvalidId === undefined) firstInvalidId = question.id;
    });
    if (errors.length) {
      setSelectedId(firstInvalidId ?? null);
      setSaveResults((current) => ({ ...current, [taskId]: { errors } }));
      return;
    }
    setSaving(true);
    try {
      await saveQuizQuestions(taskId, normalized);
      updateDraft(null);
      setSaveResults((current) => ({
        ...current,
        [taskId]: {
          notice: normalized.length
            ? "Вопросы опубликованы."
            : "Тест для задания отключён.",
        },
      }));
    } catch (error) {
      setSaveResults((current) => ({
        ...current,
        [taskId]: {
          errors: [error instanceof Error ? error.message : "Не удалось сохранить вопросы. Попробуйте ещё раз."],
        },
      }));
    } finally {
      setSaving(false);
    }
  }

  let statusText = "Опубликованная версия";
  if (draft !== undefined) statusText = "Черновик в этой вкладке. Изменения ещё не опубликованы.";
  else if (loadStatus === "ready" && !questions.length) statusText = "Тест отключён.";
  if (saveResult && "notice" in saveResult) statusText = saveResult.notice;
  if (loadStatus === "loading") statusText = "Загружаем опубликованные вопросы…";
  if (loadStatus === "error" && draft === undefined) statusText = "";
  if (saving) statusText = "Публикуем…";

  return (
    <section className={styles.editor} aria-label={name("admin.quizHeading")}>
      <QuizNavigation taskId={taskId} drafts={drafts} saving={saving} onSelect={(nextTask) => {
        if (nextTask.id === taskId) return;
        setTask(nextTask);
        setSelectedId(null);
        setPreviewOpen(false);
      }} />
      <div className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.context}>
            <BookOpen size={16} aria-hidden="true" />
            <span>{name(`module.${task.module}`)}</span>
            {taskTitle !== quizTitle && <><ChevronRight size={14} aria-hidden="true" /><span>{taskTitle}</span></>}
          </div>
          <div className={styles.titleRow}>
            <h2>{quizTitle}</h2>
            <button type="button" className="button button-secondary" disabled={!canEdit}
              aria-expanded={previewOpen} aria-controls="quiz-editor-preview"
              onClick={() => setPreviewOpen(!previewOpen)}>
              <Eye size={16} aria-hidden="true" />
              {previewOpen ? name("admin.hidePreview") : name("admin.preview")}
            </button>
          </div>
        </header>
        <section id="quiz-editor-preview" className={styles.preview} aria-labelledby="quiz-preview-title"
          hidden={!previewOpen || !canEdit}>
          <h3 id="quiz-preview-title">{name("admin.preview")}</h3>
          {canEdit && previewOpen && (questions.length
            ? <QuizPreview key={taskId + JSON.stringify(questions)} questions={questions} />
            : <p>В тесте пока нет вопросов.</p>)}
        </section>
        <form className={styles.form} noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {canEdit && (
            <section className={styles.questions} aria-labelledby="quiz-questions-title">
              <div className={styles.listHeading}>
                <h3 id="quiz-questions-title">{name("admin.questionCount")} {questions.length}</h3>
                <button type="button" className="button button-secondary" disabled={saving} onClick={addQuestion}>
                  <Plus size={16} aria-hidden="true" />{name("admin.addQuestion")}
                </button>
              </div>
              {questions.length ? (
                <ol className={styles.questionList} aria-label="Список вопросов">
                  {questions.map((item, index) => (
                    <li key={item.id}>
                      <button type="button" aria-current={item.id === question?.id ? "true" : undefined}
                        title={item.prompt} onClick={() => setSelectedId(item.id)}>
                        <span className={styles.questionNumber}><span className="sr-only">{name("quiz.question")} </span>{index + 1}</span>
                        <span className={styles.questionLabel}>{item.prompt.trim() || "Новый вопрос"}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : <p className={styles.empty}>{draft !== undefined
                ? "После публикации пустого списка тест станет недоступен студентам."
                : "Добавьте вопрос и опубликуйте тест, чтобы открыть его студентам."}</p>}
            </section>
          )}
          {canEdit && question && (
            <fieldset key={question.id} className={styles.question} disabled={saving}>
              <legend>{name("quiz.question")} {questions.indexOf(question) + 1}</legend>
              <label className={styles.field}>
                {name("admin.questionText")}
                <textarea ref={promptInput} rows={2} value={question.prompt}
                  onChange={(event) => updateQuestion(question.id, { prompt: event.target.value })} />
              </label>
              <fieldset className={styles.options}>
                <legend>{name("admin.answerOptions")}</legend>
                <p>Введите минимум два разных ответа и отметьте правильный.</p>
                {question.options.map((option, index) => {
                  const optionLabel = `${name("admin.option")} ${index + 1}`;
                  const correctLabel = `${name("admin.correct")} ${optionLabel.toLocaleLowerCase("ru")}`;
                  const deleteLabel = `${name("common.delete")} ${optionLabel.toLocaleLowerCase("ru")}`;
                  return (
                    <div key={index} className={styles.option}>
                      <label className={styles.correct} title={correctLabel}>
                        <input type="radio" name={`correct-${question.id}`} checked={question.correctIndex === index}
                          onChange={() => updateQuestion(question.id, { correctIndex: index })} />
                        <span className="sr-only">{correctLabel}</span>
                      </label>
                      <label className={styles.field}>
                        <span className="sr-only">{optionLabel}</span>
                        <input type="text" placeholder={optionLabel} value={option}
                          onChange={(event) => updateQuestion(question.id, {
                            options: question.options.map((text, i) => i === index ? event.target.value : text),
                          })} />
                      </label>
                      <button type="button" className={styles.iconButton} disabled={question.options.length <= 2}
                        aria-label={deleteLabel} title={deleteLabel} onClick={() => {
                          let correctIndex = question.correctIndex;
                          if (index === correctIndex) correctIndex = -1;
                          else if (index < correctIndex) correctIndex--;
                          updateQuestion(question.id, { options: question.options.filter((_, i) => i !== index), correctIndex });
                        }}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </fieldset>
              <div className={styles.fieldActions}>
                <button type="button" className="button button-secondary"
                  onClick={() => updateQuestion(question.id, { options: [...question.options, ""] })}>
                  <Plus size={15} aria-hidden="true" />{name("admin.addOption")}
                </button>
              </div>
              <label className={styles.field}>
                {name("admin.explanation")}
                <textarea rows={2} value={question.explanation}
                  onChange={(event) => updateQuestion(question.id, { explanation: event.target.value })} />
              </label>
              <div className={styles.fieldActions}>
                <button type="button" className={`button button-secondary ${styles.remove}`}
                  onClick={() => removeQuestion(question.id)}>
                  <Trash2 size={15} aria-hidden="true" />{name("admin.deleteQuestion")}
                </button>
              </div>
            </fieldset>
          )}
          <footer className={styles.footer}>
            {loadStatus === "error" && (
              <div className={styles.problem} role="alert">
                <p>Не удалось загрузить опубликованные вопросы.</p>
                <button type="button" className="button button-secondary" onClick={() => void refreshCloudQuestions()}>
                  Повторить загрузку
                </button>
              </div>
            )}
            {saveResult && "errors" in saveResult && (
              <div className={styles.problem} role="alert">
                <p>Не удалось опубликовать тест.</p>
                <ul>{saveResult.errors.map((error) => <li key={error}>{error}</li>)}</ul>
              </div>
            )}
            <div className={styles.publishRow}>
              <span role="status">{statusText}</span>
              <button type="submit" className="button button-primary" disabled={saving || loadStatus !== "ready" || draft === undefined}>
                {draft?.length === 0 ? "Отключить тест" : name("admin.saveQuiz")}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </section>
  );
}

function QuizNavigation({ taskId, drafts, saving, onSelect }: {
  taskId: string;
  drafts: Drafts;
  saving: boolean;
  onSelect: (task: Task) => void;
}) {
  const name = useSiteNames();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase("ru");
  const groups = modules.map((module) => {
    const title = name(`module.${module.id}`);
    const items = tasks.filter((item) => item.module === module.id && (
      [title, name(`task.${item.id}`), name(`quiz.title.${item.id}`)].some(
        (text) => text.toLocaleLowerCase("ru").includes(query),
      )
    ));
    return { id: module.id, title, items };
  }).filter((group) => group.items.length > 0);

  return (
    <aside className={styles.library} aria-label="Задания по модулям">
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Поиск тестов" placeholder="Модуль, задание или тест"
          value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <div className={styles.outline}>
        {groups.map((group) => (
          <div className={styles.group} key={group.id}>
            <h3>{group.id}. {group.title}</h3>
            {group.items.map((item) => {
              const taskTitle = name(`task.${item.id}`);
              const quizTitle = name(`quiz.title.${item.id}`);
              return (
                <button type="button" key={item.id} disabled={saving}
                  aria-current={taskId === item.id ? "true" : undefined}
                  onClick={() => onSelect(item)}>
                  <span className={styles.taskLabel}>
                    {taskTitle}{quizTitle !== taskTitle && <small>{quizTitle}</small>}
                  </span>
                  {drafts[item.id] !== undefined && <span className={styles.draftBadge}>{name("admin.draftBadge")}</span>}
                </button>
              );
            })}
          </div>
        ))}
        {!groups.length && <p role="status" className={styles.noResults}>По вашему запросу заданий не найдено.</p>}
      </div>
    </aside>
  );
}

function QuizPreview({ questions }: { questions: QuizQuestion[] }) {
  const name = useSiteNames();
  const [current, setCurrent] = useState(0);
  const [answer, setAnswer] = useState<number | null>(null);
  const question = questions[current];
  const lastQuestion = current === questions.length - 1;
  const correctOption = question.options[question.correctIndex];
  const optionText = (index: number) =>
    question.options[index]?.trim() || `${name("admin.option")} ${index + 1}`;

  return (
    <div className={styles.previewBody}>
      <div className={quizStyles.message}>
        <small>{name("quiz.question")} {current + 1} из {questions.length}</small>
        <p>{question.prompt.trim() || "Текст вопроса ещё не заполнен."}</p>
      </div>
      {answer === null ? (
        <fieldset className={quizStyles.options}>
          <legend>{name("quiz.choose")} {current + 1}</legend>
          {question.options.map((_, index) => (
            <button
              key={index}
              type="button"
              className={quizStyles.option}
              onClick={() => setAnswer(index)}
            >
              {index + 1}. {optionText(index)}
            </button>
          ))}
        </fieldset>
      ) : (
        <>
          <div className={`${quizStyles.message} ${quizStyles.answer}`}>
            <small>{name("quiz.yourAnswer")}</small>
            <p>{optionText(answer)}</p>
          </div>
          <div className={quizStyles.message} role="status">
            {correctOption === undefined ? (
              <strong>Правильный ответ ещё не выбран.</strong>
            ) : (
              <>
                <strong>{answer === question.correctIndex ? name("quiz.correct") : name("quiz.wrong")}</strong>
                {answer !== question.correctIndex && (
                  <p>{name("quiz.correctAnswer")} {optionText(question.correctIndex)}</p>
                )}
              </>
            )}
            {question.explanation.trim() && <p>{question.explanation}</p>}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setCurrent(lastQuestion ? 0 : current + 1);
                setAnswer(null);
              }}
            >
              {lastQuestion ? name("quiz.retry") : name("quiz.next")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
