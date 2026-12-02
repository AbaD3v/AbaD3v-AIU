"use client";

import type { useSqlAssistant } from "@/app/lib/sql/assistant";
import styles from "./assistant-response.module.css";

export default function AssistantResponse({ assistant }: { assistant: ReturnType<typeof useSqlAssistant> }) {
  if (assistant.status === "idle") return null;
  if (assistant.status === "loading") return <p role="status" className={styles.loading}>Готовим ответ…</p>;
  if (assistant.status === "error") return (
    <div className={styles.error}>
      <p role="alert">{assistant.text}</p>
      <button type="button" className="button button-secondary" onClick={assistant.retry}>Повторить запрос</button>
    </div>
  );
  return <div className={styles.answer} role="status">{assistant.text}</div>;
}
