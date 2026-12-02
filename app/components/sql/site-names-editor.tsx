"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { FileText, RotateCcw, Search } from "lucide-react";
import {
  MAX_NAME_LENGTH,
  mergeNameChanges,
  nameGroups,
  resolveName,
  type NameChanges,
  type NameKey,
} from "@/app/lib/site-names/registry";
import { refreshCloudNames, saveSiteNames, useNameDefaults, useNamesLoadStatus, useNameValues } from "@/app/lib/site-names/store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import layout from "@/app/admin/practice-content-editor.module.css";
import styles from "./site-names-editor.module.css";

const contentGroupIds = new Set(["modules", "module-filters", "tasks", "quizzes", "tables"]);
const sections = [
  { title: "Страницы и интерфейс", groups: nameGroups.filter(({ id }) =>
    !contentGroupIds.has(id) && (cloudEnabled || id !== "reference")) },
  { title: "Учебные материалы", groups: nameGroups.filter(({ id }) => contentGroupIds.has(id)) },
];

function missingVariables(text: string, variables: readonly string[]) {
  return variables.filter((variable) => !text.includes(variable));
}

const variablesByKey = new Map(nameGroups.flatMap(({ fields }) => fields.map(({ key, original }) =>
  [key, [...new Set(original.match(/\{[a-zA-Z][a-zA-Z0-9]*\}/g) ?? [])]] as const)));

function inputId(key: NameKey) {
  return `site-names-${key}`;
}

export default function SiteNamesEditor() {
  const stored = useNameValues();
  const defaults = useNameDefaults();
  const loadStatus = useNamesLoadStatus();
  const [selectedId, select] = useState(nameGroups[0].id);
  const [editedMatch, setEditedMatch] = useState<NameKey | null>(null);
  const [search, setSearch] = useState("");
  const [changes, setChanges] = useState<NameChanges>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const count = Object.keys(changes).length;
  const disabled = saving || loadStatus !== "ready";
  const name = (key: NameKey) => resolveName(key, stored, defaults);
  const draft = mergeNameChanges(stored, changes);
  const query = search.trim().toLocaleLowerCase("ru");
  const matches = (value: string) => value.toLocaleLowerCase("ru").includes(query);
  const results = sections.map(({ title, groups }) => ({
    title,
    groups: groups.flatMap((group) => {
      const fields = matches(title) || matches(group.title) ? group.fields : group.fields.filter(({ key, original }) =>
        key === editedMatch || matches(original) || matches(key) ||
        matches(name(key)) || matches(resolveName(key, draft, defaults)),
      );
      const dirty = group.fields.some(({ key }) => key in changes);
      return fields.length ? [{ ...group, fields, dirty }] : [];
    }),
  }));
  const visibleGroups = results.flatMap(({ groups }) => groups);
  const active = visibleGroups.find(({ id }) => id === selectedId) ?? visibleGroups[0];

  function updateSearch(value: string) {
    setEditedMatch(null);
    setSearch(value);
  }

  function change(key: NameKey, value: string | null) {
    setNotice("");
    setError("");
    setChanges((current) => {
      const next = { ...current };
      if (value === null ? stored[key] === undefined : value === name(key)) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    });
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !count) return;
    setNotice("");
    setError("");
    for (const { id, fields } of nameGroups) {
      for (const { key, original } of fields) {
        const value = changes[key];
        if (typeof value !== "string") continue;
        const missing = missingVariables(value, variablesByKey.get(key) ?? []);
        const length = value.trim().length;
        const problem = !length ? `Заполните поле «${original}» или верните исходный текст.`
          : length > MAX_NAME_LENGTH ? `Сократите текст в поле «${original}» до ${MAX_NAME_LENGTH} символов.`
          : missing.length ? `Добавьте ${missing.join(", ")} в поле «${original}».` : "";
        if (!problem) continue;
        updateSearch("");
        select(id);
        setError(problem);
        requestAnimationFrame(() => document.getElementById(inputId(key))?.focus());
        return;
      }
    }
    setSaving(true);
    try {
      await saveSiteNames(changes);
      setChanges({});
      setNotice("Изменения опубликованы.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось опубликовать изменения. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={layout.editor}>
      <aside className={layout.library} aria-label={name("admin.namesHeading")}>
        <label className={layout.search}>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            placeholder="Найти группу или текст"
            aria-label={name("admin.namesSearch")}
            value={search}
            onChange={(event) => updateSearch(event.target.value)}
          />
        </label>
        <div className={layout.outline}>
          {results.map(({ title, groups }) => groups.length > 0 && (
            <div key={title} className={layout.group}>
              <h3>{title}</h3>
              {groups.map(({ id, title, dirty }) => (
                <button key={id} type="button" aria-current={id === active?.id ? "true" : undefined}
                  onClick={() => { select(id); if (id !== active?.id) setEditedMatch(null); }}>
                  <span>{title}</span>
                  {dirty && <span className={layout.dot} aria-label="Есть изменения" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>
      <form className={layout.panel} onSubmit={publish} noValidate aria-busy={saving}>
        {active ? (
          <>
            <header className={layout.header}>
              <h2>{active.title}</h2>
            </header>
            <div className={layout.fields}>
              {active.fields.map(({ key, original }) => {
                const value = resolveName(key, draft, defaults);
                const defaultText = defaults[key] ?? original;
                const pending = key in changes;
                const variables = variablesByKey.get(key) ?? [];
                const id = inputId(key);
                const inputProps = {
                  id, name: key, value, required: true, disabled,
                  "aria-describedby": variables.length ? `${id}-variables` : undefined,
                  "aria-invalid": pending && (
                    !value.trim() || value.trim().length > MAX_NAME_LENGTH || missingVariables(value, variables).length > 0
                  ),
                  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                    if (query) setEditedMatch(key);
                    select(active.id);
                    change(key, event.target.value);
                  },
                };
                return (
                  <div key={key} className={layout.field}>
                    <div className={layout.fieldHeading}>
                      <label htmlFor={id}>{original}</label>
                      <button type="button" className={`${layout.reset} ${styles.reset}`}
                        aria-label={`${name("admin.resetName")} — ${original}`}
                        title={name("admin.resetName")}
                        disabled={disabled || changes[key] === null || (stored[key] === undefined && !pending)}
                        onClick={() => {
                          if (query) setEditedMatch(key);
                          select(active.id);
                          change(key, null);
                        }}>
                        <RotateCcw size={15} aria-hidden="true" />
                      </button>
                    </div>
                    {defaultText.length > 65 || defaultText.includes("\n") || key === "reference.orderSteps"
                      ? <textarea {...inputProps} rows={3} />
                      : <input {...inputProps} type="text" />}
                    {variables.length > 0 && (
                      <small id={`${id}-variables`}>Обязательные подстановки: {variables.join(", ")}</small>
                    )}
                    {pending && (
                      <small>
                        {changes[key] === null ? "Исходный текст будет восстановлен" : name("admin.nameSaved") + " · " + name(key)}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className={layout.empty}>
            <FileText size={28} aria-hidden="true" />
            <h2>{name("admin.namesNotFound")}</h2>
            <button className="button button-secondary" type="button" onClick={() => updateSearch("")}>
              {name("common.clearSearch")}
            </button>
          </div>
        )}
        <footer className={layout.footer}>
          {loadStatus === "error" && (
            <div className={layout.problem} role="alert">
              {name("admin.namesLoadError")}{" "}
              <button type="button" onClick={() => void refreshCloudNames()}>{name("admin.namesRetry")}</button>
            </div>
          )}
          {error && <p className={layout.problem} role="alert">{error}</p>}
          <div className={layout.publishRow}>
            <span role="status">
              {loadStatus === "loading" ? name("admin.namesLoading") : notice || `Полей к публикации: ${count}`}
            </span>
            <button type="submit" className="button button-primary" disabled={disabled || !count}>
              {saving ? "Публикуем…" : name("admin.saveNames")}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
