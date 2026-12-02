"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { getAccounts, subscribeAccounts, useAccounts } from "../accounts/store";
import { cloudEnabled, getSupabase } from "../supabase/client";

type SqlContext = {
  taskId: string;
  taskText: string;
  schema: Record<string, string[]>;
  sql: string;
};

export type SqlAssistantRequest =
  | { mode: "explain-error"; context: SqlContext & { feedback: string } }
  | { mode: "ask"; context: SqlContext & { question: string } }
  | { mode: "review-quiz"; context: { taskId: string; mistakes: { question: string; given: string; correct: string }[] } };

type SuggestQuestionRequest = { mode: "suggest-question"; context: SqlContext & { feedback?: string } };

export type WorkspaceAssistantRequest = Exclude<SqlAssistantRequest, { mode: "review-quiz" }>;

type Reply = {
  status: "idle" | "loading" | "success" | "error";
  text: string;
  request: SqlAssistantRequest | null;
};
const empty: Reply = { status: "idle", text: "", request: null };
const serverSnapshot = () => empty;
const sessionExpired = "Сессия истекла. Войдите снова, чтобы обратиться к помощнику.";
const slowReply = "Помощник долго не отвечает. Попробуйте ещё раз.";
const unavailableReply = "Не удалось получить ответ помощника.";
const interruptedReply = "Запрос прерван. Повторите его, чтобы получить ответ.";
const replyTimeout = 60_000;

async function invokeSqlAssistant(request: SqlAssistantRequest | SuggestQuestionRequest, signal: AbortSignal, accountId?: string) {
  if (!cloudEnabled) throw new Error("В локальном деморежиме ИИ-помощник недоступен.");
  const client = getSupabase();
  let headers: Record<string, string> | undefined;
  if (accountId) {
    // Bind a workspace turn to the session that started it, even if auth changes before fetch.
    const { data: { session }, error } = await client.auth.getSession();
    signal.throwIfAborted();
    if (error || session?.user.id !== accountId) throw new Error(sessionExpired);
    headers = { Authorization: `Bearer ${session.access_token}` };
  }
  const { data, error, response } = await client.functions.invoke<{ data?: { text?: unknown; question?: unknown } }>("sql-assistant", {
    body: request, signal, ...(headers ? { headers } : {}),
  });
  if (error) {
    if (response?.status === 401) throw new Error(sessionExpired);
    if (response?.status === 429) throw new Error("Слишком много запросов. Немного подождите и попробуйте ещё раз.");
    throw new Error("Не удалось получить ответ помощника. Проверьте подключение и повторите запрос.");
  }
  return data?.data;
}

async function requestReply(request: SqlAssistantRequest, signal: AbortSignal, accountId?: string) {
  const text = (await invokeSqlAssistant(request, signal, accountId))?.text;
  if (typeof text !== "string" || !text.trim()) throw new Error("Помощник вернул пустой или нечитаемый ответ.");
  return text.trim();
}

const suggestedQuestions = new Map<string, string>();
const maxSuggestedQuestions = 32;
const suggestionDelay = 650;

export function useSuggestedSqlQuestion(
  { taskId, taskText, schema, sql }: SqlContext,
  feedback: string | undefined,
  accountId: string | undefined,
  enabled: boolean,
) {
  const context = useMemo(() => ({ taskId, taskText, schema, sql, ...(feedback ? { feedback } : {}) }),
    [taskId, taskText, schema, sql, feedback]);
  const key = useMemo(() => JSON.stringify([accountId, context]), [accountId, context]);
  const [suggestion, setSuggestion] = useState<{ key: string; question: string }>();

  useEffect(() => {
    if (!enabled || !accountId || !cloudEnabled) return;
    const controller = new AbortController();
    const cached = suggestedQuestions.get(key);
    const debounce = setTimeout(async () => {
      if (cached) {
        setSuggestion({ key, question: cached });
        return;
      }
      const timeout = setTimeout(() => controller.abort(), replyTimeout);
      try {
        const result = await invokeSqlAssistant({ mode: "suggest-question", context }, controller.signal, accountId);
        const question = typeof result?.question === "string" ? result.question.trim() : "";
        if (controller.signal.aborted || !question || question.length > 160) return;
        if (suggestedQuestions.size >= maxSuggestedQuestions) {
          suggestedQuestions.delete(suggestedQuestions.keys().next().value!);
        }
        suggestedQuestions.set(key, question);
        setSuggestion({ key, question });
      } catch {
        // A suggestion is optional. The composer handles its own requests and errors.
      } finally {
        clearTimeout(timeout);
      }
    }, cached ? 0 : suggestionDelay);
    return () => {
      clearTimeout(debounce);
      controller.abort();
    };
  }, [accountId, context, enabled, key]);

  return enabled && suggestion?.key === key ? suggestion.question : undefined;
}

class AssistantSession {
  private reply = empty;
  private pending?: AbortController;
  private listeners = new Set<() => void>();

  constructor(private readonly accountId: string | undefined) {}

  getSnapshot = () => this.reply;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(reply: Reply) {
    this.reply = reply;
    this.listeners.forEach((listener) => listener());
  }

  reset = () => {
    this.pending?.abort();
    this.publish(empty);
  };

  retry = () => {
    if (this.reply.status === "error" && this.reply.request) void this.send(this.reply.request);
  };

  send = async (request: SqlAssistantRequest) => {
    if (!this.accountId || getAccounts().active?.id !== this.accountId) return;
    this.pending?.abort();
    const controller = new AbortController();
    this.pending = controller;
    this.publish({ status: "loading", text: "", request });

    const timer = setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      this.publish({ status: "error", text: slowReply, request });
    }, replyTimeout);
    try {
      const text = await requestReply(request, controller.signal);
      if (!controller.signal.aborted) this.publish({ status: "success", text, request });
    } catch (error) {
      if (!controller.signal.aborted) this.publish({
        status: "error", text: error instanceof Error ? error.message : unavailableReply, request,
      });
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = undefined;
    }
  };
}

// Quiz reviews belong only to their mounted attempt.
export function useSqlAssistant() {
  const accountId = useAccounts().active?.id;
  const session = useMemo(() => new AssistantSession(accountId), [accountId]);
  useEffect(() => () => session.reset(), [session]);
  const reply = useSyncExternalStore(session.subscribe, session.getSnapshot, serverSnapshot);
  return { ...reply, send: session.send, retry: session.retry, reset: session.reset };
}

export type SqlAssistantTurn = {
  id: string;
  status: "loading" | "success" | "error";
  text: string;
  request: WorkspaceAssistantRequest;
};

const maxTurns = 10;
const emptyThread: readonly SqlAssistantTurn[] = [];
const serverThreadSnapshot = () => emptyThread;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isScopedRequest(value: unknown, taskId: string): value is WorkspaceAssistantRequest {
  if (!isRecord(value) || !isRecord(value.context)) return false;
  const { context, mode } = value;
  return context.taskId === taskId && typeof context.taskText === "string"
    && typeof context.sql === "string" && isRecord(context.schema)
    && Object.values(context.schema).every((columns) => Array.isArray(columns) && columns.every((column) => typeof column === "string"))
    && (mode === "ask" ? typeof context.question === "string" : mode === "explain-error" && typeof context.feedback === "string");
}

function readThread(key: string, accountId: string, taskId: string): readonly SqlAssistantTurn[] {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return emptyThread;
    const saved: unknown = JSON.parse(raw);
    if (!isRecord(saved) || saved.accountId !== accountId || saved.taskId !== taskId || !Array.isArray(saved.turns)) return emptyThread;
    const turns: SqlAssistantTurn[] = [];
    for (const value of saved.turns.slice(-maxTurns)) {
      if (!isRecord(value) || typeof value.id !== "string" || !value.id || typeof value.text !== "string"
        || (value.status !== "loading" && value.status !== "error" && value.status !== "success")
        || !isScopedRequest(value.request, taskId) || turns.some((turn) => turn.id === value.id)) continue;
      turns.push(value.status === "loading"
        ? { id: value.id, status: "error", text: interruptedReply, request: value.request }
        : { id: value.id, status: value.status, text: value.text, request: value.request });
    }
    return turns;
  } catch {
    return emptyThread;
  }
}

class AssistantThread {
  private turns: readonly SqlAssistantTurn[];
  private pending = false;
  private listeners = new Set<() => void>();

  constructor(private readonly taskId: string, private readonly accountId?: string, private readonly key?: string) {
    this.turns = accountId && key ? readThread(key, accountId, taskId) : emptyThread;
  }

  getSnapshot = () => this.turns;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(turns: readonly SqlAssistantTurn[]) {
    this.turns = turns;
    if (this.key) {
      try {
        window.sessionStorage.setItem(this.key, JSON.stringify({ accountId: this.accountId, taskId: this.taskId, turns }));
      } catch {
        // In-memory turns and retries still work when storage is unavailable or full.
      }
    }
    this.listeners.forEach((listener) => listener());
  }

  send = (request: WorkspaceAssistantRequest) => {
    const accountId = this.accountId;
    if (!accountId || this.pending || getAccounts().active?.id !== accountId || request.context.taskId !== this.taskId) return false;
    const turn: SqlAssistantTurn = { id: crypto.randomUUID(), status: "loading", text: "", request };
    this.start(accountId, turn, [...this.turns, turn].slice(-maxTurns));
    return true;
  };

  retry = (turnId: string) => {
    const accountId = this.accountId;
    const turn = this.turns.find(({ id, status }) => id === turnId && status === "error");
    if (!accountId || this.pending || getAccounts().active?.id !== accountId || !turn) return false;
    this.start(accountId, turn, this.turns.map((existing) => existing.id === turnId
      ? { ...turn, status: "loading", text: "" } : existing));
    return true;
  };

  private start(accountId: string, turn: SqlAssistantTurn, turns: readonly SqlAssistantTurn[]) {
    const controller = new AbortController();
    const finish = (status: "success" | "error", text: string) => {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      unsubscribe();
      controller.abort();
      this.pending = false;
      this.publish(this.turns.map((existing) => existing.id === turn.id ? { ...turn, status, text } : existing));
    };
    const timer = setTimeout(() => finish("error", slowReply), replyTimeout);
    const unsubscribe = subscribeAccounts(() => {
      if (getAccounts().active?.id !== accountId) finish("error", interruptedReply);
    });
    this.pending = true;
    this.publish(turns);
    void requestReply(turn.request, controller.signal, accountId).then(
      (text) => finish("success", text),
      (error: unknown) => finish("error", error instanceof Error ? error.message : unavailableReply),
    );
  }
}

// Keep in-flight task replies independent of the currently displayed route.
const workspaceThreads = new Map<string, AssistantThread>();

export function useSqlAssistantThread(taskId: string) {
  const accountId = useAccounts().active?.id;
  const scopeKey = JSON.stringify([accountId ?? null, taskId]);
  const thread = useMemo(() => {
    if (!accountId || typeof window === "undefined") return new AssistantThread(taskId);
    let existing = workspaceThreads.get(scopeKey);
    if (!existing) {
      existing = new AssistantThread(taskId, accountId, `codeproof.sql-assistant.thread.v1.${scopeKey}`);
      workspaceThreads.set(scopeKey, existing);
    }
    return existing;
  }, [accountId, scopeKey, taskId]);
  const turns = useSyncExternalStore(thread.subscribe, thread.getSnapshot, serverThreadSnapshot);
  return { accountId, scopeKey, turns, pending: turns.some((turn) => turn.status === "loading"), send: thread.send, retry: thread.retry };
}
