"use client";

import { useSyncExternalStore } from "react";
import { getAccounts } from "../accounts/store";
import { cloudEnabled, getSupabase } from "../supabase/client";
import { DATASET_COUNT } from "./schema";
import {
  defaultTrainingDatabase,
  parseTrainingDatabase,
  parseTrainingDataset,
  type TrainingDatabase,
  type TrainingRows,
} from "./training-database";

const storageKey = "codeproof.training-database.v1";
type Publication = {
  config: TrainingDatabase;
  baseline?: TrainingRows;
  revision: string | null;
  status: "loading" | "ready" | "error";
};
const initial: Publication = {
  config: defaultTrainingDatabase,
  revision: null,
  status: cloudEnabled ? "loading" : "ready",
};
let publication = initial;
let checkRows: Promise<TrainingRows[]> | undefined;
let request = 0;
const listeners = new Set<() => void>();

function notify(next: Publication) {
  publication = next;
  listeners.forEach(listener => listener());
}

export async function reloadTrainingDatabase() {
  const current = ++request;
  try {
    if (cloudEnabled) {
      const client = getSupabase();
      const [published, visible] = await Promise.all([
        client.from("codeproof_training_database").select("config, revision").eq("id", true).single(),
        client.from("codeproof_training_datasets").select("rows").eq("variant", 0).single(),
      ]);
      if (current !== request) return;
      if (published.error || !published.data || visible.error || !visible.data) {
        throw published.error ?? visible.error ?? new Error("Не найдена опубликованная версия.");
      }
      const baseline = parseTrainingDataset(visible.data.rows);
      const config = parseTrainingDatabase(published.data.config, baseline);
      notify({ baseline, config, revision: published.data.revision, status: "ready" });
    } else {
      const raw = window.localStorage.getItem(storageKey);
      const saved = raw ? JSON.parse(raw) : null;
      notify({
        config: saved ? parseTrainingDatabase(saved.config) : defaultTrainingDatabase,
        revision: saved?.revision ?? null,
        status: "ready",
      });
    }
  } catch {
    if (current === request) notify({ ...publication, status: "error" });
  }
}

function onStorage(event: StorageEvent) {
  if (event.key === storageKey || event.key === null) void reloadTrainingDatabase();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void reloadTrainingDatabase();
    window.addEventListener("focus", reloadTrainingDatabase);
    if (!cloudEnabled) window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.removeEventListener("focus", reloadTrainingDatabase);
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useTrainingDatabase() {
  return useSyncExternalStore(subscribe, () => publication, () => initial);
}

export async function loadTrainingCheckDatasets(baseline?: TrainingRows) {
  if (!cloudEnabled) return undefined;
  if (!baseline) throw new Error("Учебная база ещё не загружена.");

  checkRows ??= (async () => {
    const { data, error } = await getSupabase().from("codeproof_training_datasets")
      .select("variant, rows").gt("variant", 0).order("variant");
    if (error || !data || data.length !== DATASET_COUNT - 1
      || data.some((row, index) => row.variant !== index + 1)) {
      throw new Error("Не удалось загрузить наборы для проверки SQL.");
    }
    return data.map((row) => parseTrainingDataset(row.rows));
  })().catch((error: unknown) => {
    checkRows = undefined;
    throw error;
  });
  return [baseline, ...await checkRows];
}

export async function publishTrainingDatabase(input: TrainingDatabase, previousRevision: string | null) {
  if (getAccounts().active?.role !== "admin") throw new Error("Требуется доступ администратора.");
  const { baseline } = publication;
  const config = parseTrainingDatabase(input, baseline);
  const revision = crypto.randomUUID();
  if (cloudEnabled) {
    if (!previousRevision) throw new Error("Версия для публикации недоступна. Обновите страницу.");
    const { data, error } = await getSupabase().from("codeproof_training_database")
      .update({ config, revision }).eq("id", true).eq("revision", previousRevision)
      .select("revision").maybeSingle();
    if (error) throw new Error("Не удалось опубликовать учебную базу. Повторите попытку.");
    if (!data) throw new Error("Другой администратор уже опубликовал изменения. Загрузите свежую версию.");
  } else {
    const raw = window.localStorage.getItem(storageKey);
    const existing = raw ? JSON.parse(raw) : null;
    if ((existing?.revision ?? null) !== previousRevision) {
      throw new Error("Учебная база изменилась в другой вкладке. Загрузите свежую версию.");
    }
    window.localStorage.setItem(storageKey, JSON.stringify({ config, revision }));
  }
  request += 1;
  notify({ baseline, config, revision, status: "ready" });
}
