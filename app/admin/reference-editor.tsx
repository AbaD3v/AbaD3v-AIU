"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Search } from "lucide-react";
import { modules, taskHref } from "@/app/lib/sql/course";
import { resolveReferenceCard, resolveReferenceCards } from "@/app/lib/sql/reference";
import { reloadTrainingDatabase, useTrainingDatabase } from "@/app/lib/sql/training-database-store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import {
  MAX_NAME_LENGTH, mergeNameChanges, referenceCardFields, referenceCardKey, resolveName,
  type NameChanges, type ReferenceCardField,
} from "@/app/lib/site-names/registry";
import {
  refreshCloudNames, saveSiteNames, useNameDefaults, useNamesLoadStatus, useNameValues,
} from "@/app/lib/site-names/store";
import layout from "./practice-content-editor.module.css";
import styles from "./reference-editor.module.css";

const labels: Record<ReferenceCardField, string> = {
  title: "Заголовок карточки",
  tags: "Теги SQL",
  theory: "Объяснение",
  example: "SQL-пример",
};

function matchesCard({ title, tags }: { title: string; tags: string }, query: string) {
  return `${title} ${tags}`.toLocaleLowerCase("ru").includes(query);
}

export default function ReferenceEditor() {
  const stored = useNameValues();
  const defaults = useNameDefaults();
  const database = useTrainingDatabase();
  const loadStatus = useNamesLoadStatus();
  const [selectedId, select] = useState<string>();
  const [search, setSearch] = useState("");
  const [changes, setChanges] = useState<NameChanges>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [retryingDatabase, setRetryingDatabase] = useState(false);
  const locked = saving || loadStatus !== "ready" || database.status !== "ready";
  const draft = mergeNameChanges(stored, changes);
  const cards = useMemo(() => resolveReferenceCards(stored, database.config, defaults).map(({ task, number, card }) => ({
    task,
    number: String(number).padStart(2, "0"),
    keys: referenceCardFields.map((field) => referenceCardKey(task.id, field)),
    saved: card,
  })), [stored, database.config, defaults]);
  const query = search.trim().toLocaleLowerCase("ru");
  const results = cards.filter(({ saved }) => matchesCard(saved, query));
  const active = results.find(({ task }) => task.id === selectedId) ?? results[0];
  const card = active && resolveReferenceCard(active.task.id, draft, database.config, defaults);
  const dirty = active?.keys.some((key) => key in changes);
  const restorable = active?.keys.filter((key) => defaults[key] !== undefined && stored[key] !== undefined);
  const canRestore = active?.keys.some((key) => typeof changes[key] === "string") ||
    restorable?.some((key) => changes[key] !== null);
  const hasDrafts = Object.keys(changes).length > 0;

  useEffect(() => {
    if (!hasDrafts) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasDrafts]);

  if (!cloudEnabled) {
    return <p className={layout.empty}>Для редактирования справочника подключите Supabase.</p>;
  }

  function change(field: ReferenceCardField, text: string) {
    if (!active) return;
    const key = referenceCardKey(active.task.id, field);
    select(active.task.id);
    setNotice("");
    setError("");
    setChanges((current) => {
      const next = { ...current };
      if (text === active.saved[field]) delete next[key];
      else next[key] = text;
      return next;
    });
  }

  function clearCardChanges(restoreDefaults: boolean) {
    if (!active) return;
    setChanges((current) => {
      const next = { ...current };
      for (const key of active.keys) {
        if (restoreDefaults && restorable?.includes(key)) next[key] = null;
        else delete next[key];
      }
      return next;
    });
    setError("");
    setNotice(restoreDefaults && restorable?.length
      ? "Исходная карточка будет восстановлена после сохранения."
      : "Несохранённые изменения карточки отменены.");
  }

  async function retryDatabase() {
    setRetryingDatabase(true);
    try {
      await reloadTrainingDatabase();
    } finally {
      setRetryingDatabase(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !dirty || !active || !card) return;
    const form = event.currentTarget;
    setNotice("");
    setError("");
    for (const field of referenceCardFields) {
      const length = card[field].trim().length;
      if (!length || length > MAX_NAME_LENGTH) {
        setError(`${labels[field]}: введите от 1 до ${MAX_NAME_LENGTH} символов.`);
        form.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
        return;
      }
    }
    const submitted: NameChanges = {};
    for (const key of active.keys) {
      if (changes[key] !== undefined) submitted[key] = changes[key];
    }
    setSaving(true);
    try {
      await saveSiteNames(submitted);
      select(active.task.id);
      if (!matchesCard({ title: card.title.trim(), tags: card.tags.trim() }, query)) setSearch("");
      setChanges((current) => {
        const next = { ...current };
        for (const key of active.keys) delete next[key];
        return next;
      });
      setNotice("Карточка справочника сохранена.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить карточку. Повторите попытку.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={layout.editor}>
      <aside className={layout.library} aria-label="Карточки справочника">
        <label className={layout.search}>
          <Search size={17} aria-hidden="true" />
          <input type="search" aria-label="Поиск карточек" placeholder="Найти карточку или тег SQL"
            value={search} disabled={saving} onChange={(event) => {
              setSearch(event.target.value);
              setError("");
            }} />
        </label>
        <div className={layout.outline}>
          {modules.map(({ id }) => {
            const items = results.filter(({ task }) => task.module === id);
            if (!items.length) return null;
            return (
              <div className={layout.group} key={id}>
                <h3>{id}. {resolveName(`module.${id}`, stored, defaults)}</h3>
                {items.map(({ task, keys, saved }) => (
                  <button type="button" key={task.id} disabled={saving}
                    aria-current={task.id === active?.task.id ? "true" : undefined}
                    onClick={() => { select(task.id); setError(""); setNotice(""); }}>
                    <span className={styles.item}>
                      <span>{saved.title}</span>
                      <small>{saved.tags}</small>
                    </span>
                    {keys.some((key) => key in changes) && (
                      <span className={layout.dot} aria-label="Есть изменения" />
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </aside>
      <form className={layout.panel} onSubmit={save} noValidate aria-busy={saving}>
        {active && card ? (
          <>
            <header className={layout.header}>
              <div className={layout.context}>
                <BookOpen size={16} aria-hidden="true" />
                {resolveName(`module.${active.task.module}`, stored, defaults)}
              </div>
              <h2>{active.saved.title}</h2>
            </header>
            <fieldset disabled={locked} className={`${layout.fields} ${styles.fields}`}>
              <legend className="sr-only">Содержание выбранной карточки</legend>
              {referenceCardFields.map((field) => {
                const value = card[field];
                const length = value.trim().length;
                const id = `reference-editor-${field}`;
                const inputProps = {
                  id, name: field, value, required: true,
                  "aria-describedby": `${id}-length`,
                  "aria-invalid": !length || length > MAX_NAME_LENGTH,
                };
                return (
                  <div key={field} className={layout.field}>
                    <label htmlFor={id}>{labels[field]}</label>
                    {field === "theory" || field === "example"
                      ? <textarea {...inputProps} rows={field === "example" ? 7 : 5}
                          className={field === "example" ? `${layout.sql} ${styles.sql}` : undefined}
                          wrap={field === "example" ? "off" : undefined} spellCheck={field !== "example"}
                          onChange={(event) => change(field, event.target.value)} />
                      : <input {...inputProps} onChange={(event) => change(field, event.target.value)} />}
                    <small id={`${id}-length`}>{length} / {MAX_NAME_LENGTH}</small>
                  </div>
                );
              })}
            </fieldset>
            <section className={styles.preview} aria-labelledby="reference-preview-heading">
              <h3 id="reference-preview-heading">Предпросмотр карточки</h3>
              <article className="reference-card">
                <div>
                  <span className="reference-number">{active.number}</span>
                  <span className="reference-tags">{card.tags}</span>
                </div>
                <h2>{card.title}</h2>
                <p>{card.theory}</p>
                <pre className={`code-snippet ${styles.snippet}`} tabIndex={0} aria-label="SQL-пример в предпросмотре">
                  {card.example}
                </pre>
                <Link className="text-link" href={taskHref(active.task.id)}>
                  {resolveName("reference.tryTask", stored, defaults) || resolveName("database.toTask", stored, defaults)}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </article>
            </section>
          </>
        ) : (
          <div className={layout.empty}>
            <Search size={28} aria-hidden="true" />
            <h2>{cards.length ? "Карточки не найдены"
              : loadStatus === "loading" ? "Загружаем карточки…"
              : loadStatus === "error" ? "Справочник недоступен"
              : "В Supabase пока нет опубликованных карточек"}</h2>
            {cards.length > 0 && <button type="button" className="button button-secondary" onClick={() => setSearch("")}>
              Сбросить поиск
            </button>}
          </div>
        )}
        <footer className={`${layout.footer} ${styles.footer}`}>
          {loadStatus === "error" && (
            <div className={layout.problem} role="alert">
              Не удалось загрузить справочник.{" "}
              <button type="button" onClick={() => void refreshCloudNames()}>Повторить загрузку справочника</button>
            </div>
          )}
          {database.status === "error" && !retryingDatabase && (
            <div className={layout.problem} role="alert">
              Не удалось загрузить учебную базу для примеров.{" "}
              <button type="button" onClick={() => void retryDatabase()}>Повторить загрузку учебной базы</button>
            </div>
          )}
          {error && <p className={layout.problem} role="alert">{error}</p>}
          <div className={layout.publishRow}>
            <span role="status">
              {loadStatus === "loading" ? "Загружаем справочник…"
                : database.status === "loading" || retryingDatabase ? "Загружаем учебную базу для примеров…"
                : notice || (dirty ? "Есть несохранённые изменения." : active
                  ? "Сохранённые карточки видны посетителям справочника." : "")}
            </span>
            {active && (
              <div className={styles.actions}>
                <button type="button" className="button button-secondary" disabled={locked || !dirty}
                  onClick={() => clearCardChanges(false)}>
                  Отменить изменения
                </button>
                <button type="button" className="button button-secondary" disabled={locked || !canRestore}
                  onClick={() => clearCardChanges(true)}>
                  Вернуть исходную карточку
                </button>
                <button type="submit" className="button button-primary" disabled={locked || !dirty}>
                  {saving ? "Сохраняем…" : "Сохранить карточку"}
                </button>
              </div>
            )}
          </div>
        </footer>
      </form>
    </div>
  );
}
