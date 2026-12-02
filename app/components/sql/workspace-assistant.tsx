"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send } from "lucide-react";
import { practiceAccountHref } from "@/app/lib/accounts/registration";
import { useSiteNames } from "@/app/lib/site-names/store";
import { taskHref } from "@/app/lib/sql/course";
import { useSqlAssistantThread, useSuggestedSqlQuestion, type SqlAssistantRequest, type SqlAssistantTurn } from "@/app/lib/sql/assistant";
import { AssistantAnswer } from "./assistant-response";
import styles from "./workspace-assistant.module.css";

type ExplainContext = Extract<SqlAssistantRequest, { mode: "explain-error" }>["context"];
export type FailedSqlAttempt = { accountId?: string; hasPublishedText: boolean; context: ExplainContext };

type Props = {
  context: Omit<ExplainContext, "feedback">;
  failure: FailedSqlAttempt | null;
  open: boolean;
  signedIn: boolean;
  sessionReady: boolean;
  contextStatus: "ready" | "loading" | "error";
  onReloadContext: () => void;
};

export default function WorkspaceAssistant({
  signedIn, sessionReady, ...chatProps
}: Props) {
  const assistant = useSqlAssistantThread(chatProps.context.taskId);
  const name = useSiteNames();

  return (
    <aside className={styles.panel} aria-labelledby="sql-assistant-heading">
      <h2 id="sql-assistant-heading" className={styles.heading}>
        <MessageCircle size={18} aria-hidden="true" />{name("practice.assistantTitle")}
      </h2>
      {!sessionReady ? <p role="status">Проверяем вход…</p> : !signedIn ? (
        <>
          <p>Войдите, чтобы задать вопрос или разобрать ошибку с ИИ.</p>
          <Link className="button button-secondary" href={practiceAccountHref(taskHref(chatProps.context.taskId))}>
            Войти
          </Link>
        </>
      ) : <Conversation key={assistant.scopeKey} assistant={assistant} {...chatProps} />}
    </aside>
  );
}

function Conversation({
  assistant, context, failure, open, contextStatus, onReloadContext,
}: Omit<Props, "signedIn" | "sessionReady"> & { assistant: ReturnType<typeof useSqlAssistantThread> }) {
  const [question, setQuestion] = useState("");
  const name = useSiteNames();
  const feed = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const moveCaretToEnd = useRef(false);
  const followLatest = useRef(true);
  const { pending, turns } = assistant;
  const canSend = !pending && contextStatus === "ready" && Boolean(question.trim());
  const failedContext = failure?.context;
  const feedback = failedContext?.taskId === context.taskId && failedContext.sql === context.sql
    ? failedContext.feedback : undefined;
  const suggestion = useSuggestedSqlQuestion(context, feedback, assistant.accountId,
    open && contextStatus === "ready" && question === "");

  useLayoutEffect(() => {
    const textarea = input.current;
    if (!textarea) return;
    if (question) {
      textarea.style.height = "0px";
      textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
    } else {
      textarea.style.removeProperty("height");
    }
    if (moveCaretToEnd.current) {
      textarea.setSelectionRange(question.length, question.length);
      moveCaretToEnd.current = false;
    }
  }, [question]);

  useLayoutEffect(() => {
    if (feed.current && followLatest.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [turns]);

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSend && assistant.send({ mode: "ask", context: { ...context, question: question.trim() } })) {
      setQuestion("");
    }
  }

  function insertSuggestion() {
    if (!suggestion || question) return;
    moveCaretToEnd.current = true;
    setQuestion(suggestion);
    input.current?.focus();
  }

  function explain() {
    if (!failure || pending || (!failure.hasPublishedText && contextStatus !== "ready")) return;
    const attempt = failure.context;
    assistant.send({
      mode: "explain-error",
      context: failure.hasPublishedText ? attempt : { ...attempt, taskText: context.taskText },
    });
  }

  return (
    <>
      {failure && (
        <div className={styles.explain}>
          <button type="button" className="button button-secondary" onClick={explain}
            disabled={pending || (!failure.hasPublishedText && contextStatus !== "ready")}>
            Объяснить ошибку
          </button>
          {failure.context.sql !== context.sql && <p className={styles.edited}>
            Черновик изменён. Разбор относится к запросу из неудачной попытки.
          </p>}
        </div>
      )}
      {contextStatus === "loading" && <p className={styles.contextNotice} role="status">Загружаем условие и схему задания…</p>}
      {contextStatus === "error" && (
        <div className={styles.contextNotice} role="alert">
          <p>Не удалось загрузить материалы задания.</p>
          <button type="button" className="text-link" onClick={onReloadContext}>Повторить загрузку</button>
        </div>
      )}
      <div className={styles.feed} ref={feed} role="log" aria-label="Переписка с помощником"
        aria-relevant="additions text" tabIndex={0} onScroll={({ currentTarget }) => {
          const { scrollHeight, clientHeight, scrollTop } = currentTarget;
          followLatest.current = scrollHeight - clientHeight - scrollTop <= 2;
        }}>
        {turns.length ? (
          <ol className={styles.messages} role="list">
            {turns.map((turn) => <ConversationTurn key={turn.id} turn={turn} pending={pending} onRetry={assistant.retry} />)}
          </ol>
        ) : <p className={styles.empty}>Задайте вопрос о текущем задании.</p>}
      </div>
      <form className={styles.composer} onSubmit={submitQuestion}>
        <label htmlFor="sql-assistant-question">{name("practice.assistantQuestion")}</label>
        <div className={styles.questionField}>
          <textarea id="sql-assistant-question" ref={input} rows={1} maxLength={2000} value={question}
            enterKeyHint="send" onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (canSend) event.currentTarget.form?.requestSubmit();
            }} />
          {suggestion && (
            <button type="button" className={styles.suggestion} onClick={insertSuggestion}
              aria-label={`Вставить предложенный вопрос: ${suggestion}`}>
              {suggestion}
            </button>
          )}
        </div>
        <button className="button button-primary" type="submit" disabled={!canSend}>
          <Send size={14} aria-hidden="true" />{name("practice.assistantSend")}
        </button>
      </form>
    </>
  );
}

function ConversationTurn({ turn, pending, onRetry }: {
  turn: SqlAssistantTurn;
  pending: boolean;
  onRetry: (turnId: string) => void;
}) {
  const { request, status, text } = turn;
  const isQuestion = request.mode === "ask";
  return (
    <li className={styles.turn}>
      <div className={`${styles.message} ${styles.student}`}>
        <span className={styles.author}>Вы</span>
        <p>{isQuestion ? request.context.question : "Объясни ошибку в запросе"}</p>
      </div>
      <div className={`${styles.message} ${styles.assistant}${status === "error" ? ` ${styles.error}` : ""}`}>
        <span className={styles.author}>Помощник</span>
        {status === "loading" ? <p className={styles.pending}>Готовим ответ…</p> : status === "error" ? (
          <>
            <p role="alert">{text}</p>
            <button type="button" className="button button-secondary" disabled={pending} onClick={() => onRetry(turn.id)}>
              Повторить запрос
            </button>
          </>
        ) : <AssistantAnswer text={text} />}
        {request.context.sql.trim() && (
          <details className={styles.source}>
            <summary>{isQuestion ? "SQL на момент вопроса" : "SQL из неудачной попытки"}</summary>
            <pre>{request.context.sql}</pre>
          </details>
        )}
      </div>
    </li>
  );
}
