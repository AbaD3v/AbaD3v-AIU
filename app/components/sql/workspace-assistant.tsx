"use client";

import Link from "next/link";
import { useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { practiceAccountHref } from "@/app/lib/accounts/registration";
import { taskHref } from "@/app/lib/sql/course";
import { useSqlAssistant, type SqlAssistantRequest } from "@/app/lib/sql/assistant";
import { cloudEnabled } from "@/app/lib/supabase/client";
import { MAX_ASSISTANT_QUESTION_LENGTH } from "@/supabase/functions/_shared/sql-assistant-limits.mjs";
import AssistantResponse from "./assistant-response";
import styles from "./workspace-assistant.module.css";

type ExplainContext = Extract<SqlAssistantRequest, { mode: "explain-error" }>["context"];
export type FailedSqlAttempt = { accountId?: string; hasPublishedText: boolean; context: ExplainContext };

type Props = {
  context: Omit<ExplainContext, "feedback">;
  failure: FailedSqlAttempt | null;
  signedIn: boolean;
  sessionReady: boolean;
  contextStatus: "ready" | "loading" | "error";
  onReloadContext: () => void;
};

export default function WorkspaceAssistant({
  context, failure, signedIn, sessionReady, contextStatus, onReloadContext,
}: Props) {
  const [question, setQuestion] = useState("");
  const assistant = useSqlAssistant(context.taskId);
  const pending = assistant.status === "loading";
  const request = assistant.request;
  const submitted = request && request.mode !== "review-quiz" ? request : null;
  const submittedQuestion = question.trim().slice(0, MAX_ASSISTANT_QUESTION_LENGTH);

  function explain() {
    if (!failure || pending || (!failure.hasPublishedText && contextStatus !== "ready")) return;
    const attempt = failure.context;
    assistant.send({
      mode: "explain-error",
      context: failure.hasPublishedText ? attempt : { ...attempt, taskText: context.taskText },
    });
  }

  return (
    <aside className={styles.panel} aria-labelledby="sql-assistant-heading">
      <h2 id="sql-assistant-heading" className={styles.heading}>
        <MessageCircle size={18} aria-hidden="true" />Помощник по SQL
      </h2>
      {!cloudEnabled ? <p>ИИ-помощник недоступен в локальном деморежиме.</p>
        : !sessionReady ? <p role="status">Проверяем вход…</p> : !signedIn ? (
        <>
          <p>Войдите, чтобы задать вопрос или разобрать ошибку с ИИ.</p>
          <Link className="button button-secondary" href={practiceAccountHref(taskHref(context.taskId))}>
            Войти
          </Link>
        </>
      ) : (
        <>
          {failure && (
            <div>
              <button type="button" className="button button-secondary" onClick={explain}
                disabled={pending || (!failure.hasPublishedText && contextStatus !== "ready")}>
                Объяснить ошибку
              </button>
              {failure.context.sql !== context.sql && <p className={styles.edited}>
                Черновик изменён. Разбор относится к запросу из неудачной попытки.
              </p>}
            </div>
          )}
          <form className={styles.form} onSubmit={(event) => {
            event.preventDefault();
            if (submittedQuestion && !pending && contextStatus === "ready") {
              assistant.send({ mode: "ask", context: { ...context, question: submittedQuestion } });
            }
          }}>
            <label htmlFor="sql-assistant-question">Задать вопрос</label>
            <textarea id="sql-assistant-question" rows={3} value={question} maxLength={MAX_ASSISTANT_QUESTION_LENGTH}
              onChange={(event) => setQuestion(event.target.value)} />
            <button className="button button-primary" type="submit"
              disabled={pending || !submittedQuestion || contextStatus !== "ready"}>
              <Send size={14} aria-hidden="true" />Отправить
            </button>
          </form>
          {contextStatus === "loading" && <p role="status">Загружаем условие и схему задания…</p>}
          {contextStatus === "error" && (
            <div role="alert">
              <p>Не удалось загрузить материалы задания.</p>
              <button type="button" className="text-link" onClick={onReloadContext}>Повторить загрузку</button>
            </div>
          )}
          {submitted && (
            <details className={styles.source}>
              <summary>{submitted.mode === "ask" ? "Отправленный вопрос и SQL" : "SQL из неудачной попытки"}</summary>
              {submitted.mode === "ask" && <p>{submitted.context.question}</p>}
              <pre>{submitted.context.sql}</pre>
            </details>
          )}
          <AssistantResponse assistant={assistant} />
        </>
      )}
    </aside>
  );
}
