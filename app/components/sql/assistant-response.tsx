"use client";

import { Check, CircleAlert, Copy, LoaderCircle, RotateCcw } from "lucide-react";
import { useState } from "react";
import type { useSqlAssistant } from "@/app/lib/sql/assistant";
import styles from "./assistant-response.module.css";

type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; start: number | null; items: string[] }
  | { kind: "code"; text: string; sql: boolean };

const fence = /^[ \t]{0,3}(\x60{3,}|~{3,})(?:[ \t]*([\w-]+))?[ \t]*$/;
const listItem = /^\s*(?:(\d{1,9})[.)]|[-*+•])\s+(\S.*)$/;
const sqlStart = /^\s*(?:SELECT|WITH)(?:\s+[\w*(\x60"'\[]|$)/i;
const sqlClause = /^\s*(?:SELECT|FROM|WHERE|JOIN|(?:LEFT|RIGHT|INNER|OUTER|CROSS)\s+JOIN|ON|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET|UNION|INTERSECT|EXCEPT)\b/i;
const inlineToken = /(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\b(?:ORDER BY|GROUP BY|LEFT JOIN|INNER JOIN|RIGHT JOIN|CROSS JOIN|UNION ALL|IS NOT NULL|IS NULL|SELECT|FROM|WHERE|JOIN|HAVING|LIMIT|OFFSET|DISTINCT|AS|ON|UNION|WITH|NULL|AND|OR|ASC|DESC|INSERT|UPDATE|DELETE|VALUES|INTO|SET|CASE|WHEN|THEN|ELSE|END|COUNT|SUM|AVG|MIN|MAX)\b)/g;

function bareSqlEnd(lines: string[], start: number) {
  const firstLine = lines[start].trimEnd();
  if (!sqlStart.test(firstLine) || firstLine.endsWith(";")) return start;
  let end = start + 1;
  let hasClause = false;
  while (end < lines.length && lines[end].trim()) {
    const line = lines[end];
    const clause = sqlClause.test(line);
    if (!clause && !/^[ \t]+\S|^\s*[);]/.test(line)) break;
    hasClause ||= clause;
    end++;
    if (line.trimEnd().endsWith(";")) return end;
  }
  return hasClause ? end : start;
}

function blocksOf(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index++;
      continue;
    }

    const opening = fence.exec(line);
    if (opening) {
      const marker = opening[1];
      const language = opening[2]?.toLowerCase();
      const start = ++index;
      while (index < lines.length) {
        const closing = lines[index].trim();
        if (closing.length >= marker.length && closing === marker[0].repeat(closing.length)) break;
        index++;
      }
      const code = lines.slice(start, index).join("\n");
      if (code.trim()) {
        blocks.push({ kind: "code", text: code, sql: !language || language === "sql" || language === "sqlite" });
      }
      index++;
      continue;
    }

    const item = listItem.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      const items = [item[2].trim()];
      index++;
      while (index < lines.length) {
        const next = listItem.exec(lines[index]);
        if (!next || (next[1] !== undefined) !== ordered) break;
        items.push(next[2].trim());
        index++;
      }
      blocks.push({ kind: "list", start: ordered ? Number(item[1]) : null, items });
      continue;
    }

    const sqlEnd = bareSqlEnd(lines, index);
    if (sqlEnd > index) {
      blocks.push({ kind: "code", text: lines.slice(index, sqlEnd).join("\n"), sql: true });
      index = sqlEnd;
      continue;
    }

    const start = index++;
    while (index < lines.length && lines[index].trim() && !fence.test(lines[index])
        && !listItem.test(lines[index]) && bareSqlEnd(lines, index) === index) index++;
    blocks.push({ kind: "paragraph", text: lines.slice(start, index).map((part) => part.trim()).join("\n") });
  }
  return blocks;
}

function inline(text: string) {
  return text.split(inlineToken).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <code key={index} className={styles.inlineCode}>{part.startsWith("\x60") ? part.slice(1, -1) : part}</code>;
  });
}

function CodeBlock({ text, sql }: { text: string; sql: boolean }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }

  return (
    <figure className={styles.codeBlock}>
      <figcaption className={styles.codeToolbar}>
        <span>{sql ? "SQL" : "Код"}</span>
        <button type="button" className={styles.copyButton} onClick={copy}>
          {copyStatus === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copyStatus === "copied" ? "Скопировано" : "Копировать"}
        </button>
      </figcaption>
      <pre tabIndex={0} role="region" aria-label={sql ? "SQL-пример" : "Пример кода"}><code>{text}</code></pre>
      <span role="status" className={copyStatus === "error" ? styles.copyError : "sr-only"}>
        {copyStatus === "copied" && "Код скопирован."}
        {copyStatus === "error" && "Не удалось скопировать код."}
      </span>
    </figure>
  );
}

export function AssistantAnswer({ text }: { text: string }) {
  return (
    <section className={styles.content} aria-label="Ответ помощника" aria-live="polite">
      {blocksOf(text).map((block, index) => {
        if (block.kind === "code") return <CodeBlock key={index + ":" + block.text} text={block.text} sql={block.sql} />;
        if (block.kind === "paragraph") return <p key={index}>{inline(block.text)}</p>;
        const items = block.items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>);
        return block.start === null ? <ul key={index}>{items}</ul> : <ol key={index} start={block.start}>{items}</ol>;
      })}
    </section>
  );
}

export default function AssistantResponse({ assistant }: { assistant: ReturnType<typeof useSqlAssistant> }) {
  if (assistant.status === "idle") return null;
  if (assistant.status === "loading") return (
    <p role="status" className={styles.loading}>
      <LoaderCircle className={styles.spinner} size={16} aria-hidden="true" />Готовим ответ…
    </p>
  );
  if (assistant.status === "error") return (
    <div className={styles.error}>
      <p role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{assistant.text}</span></p>
      <button type="button" className="button button-secondary" onClick={assistant.retry}>
        <RotateCcw size={14} aria-hidden="true" />Повторить запрос
      </button>
    </div>
  );
  return <div className={styles.answer}><AssistantAnswer text={assistant.text} /></div>;
}
