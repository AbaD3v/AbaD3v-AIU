"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getAccounts, useAccounts } from "../accounts/store";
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

type Reply = {
  status: "idle" | "loading" | "success" | "error";
  text: string;
  request: SqlAssistantRequest | null;
};
const empty: Reply = { status: "idle", text: "", request: null };
const serverSnapshot = () => empty;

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
      this.publish({ status: "error", text: "Помощник долго не отвечает. Попробуйте ещё раз.", request });
    }, 60_000);
    try {
      if (!cloudEnabled) throw new Error("В локальном деморежиме ИИ-помощник недоступен.");
      const { data, error, response } = await getSupabase().functions.invoke<{ data?: { text?: unknown } }>("sql-assistant", {
        body: request, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (error) {
        if (response?.status === 401) throw new Error("Сессия истекла. Войдите снова, чтобы обратиться к помощнику.");
        if (response?.status === 429) throw new Error("Слишком много запросов. Немного подождите и попробуйте ещё раз.");
        throw new Error("Не удалось получить ответ помощника. Проверьте подключение и повторите запрос.");
      }
      const text = data?.data?.text;
      if (typeof text !== "string" || !text.trim()) throw new Error("Помощник вернул пустой или нечитаемый ответ.");
      this.publish({ status: "success", text: text.trim(), request });
    } catch (error) {
      if (!controller.signal.aborted) this.publish({
        status: "error", text: error instanceof Error ? error.message : "Не удалось получить ответ помощника.", request,
      });
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = undefined;
    }
  };
}

// Workspace replies survive client-side navigation. Quiz reviews belong only to their mounted attempt.
const taskSessions = new Map<string, AssistantSession>();

export function useSqlAssistant(taskId?: string) {
  const accountId = useAccounts().active?.id;
  const session = useMemo(() => {
    if (!taskId || !accountId || typeof window === "undefined") return new AssistantSession(accountId);
    const key = `${accountId}/${taskId}`;
    let existing = taskSessions.get(key);
    if (!existing) {
      existing = new AssistantSession(accountId);
      taskSessions.set(key, existing);
    }
    return existing;
  }, [accountId, taskId]);
  useEffect(() => () => { if (!taskId) session.reset(); }, [session, taskId]);
  const reply = useSyncExternalStore(session.subscribe, session.getSnapshot, serverSnapshot);
  return { ...reply, send: session.send, retry: session.retry, reset: session.reset };
}
