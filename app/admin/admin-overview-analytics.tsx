"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, CheckCheck, Flag, Pause, UsersRound } from "lucide-react";
import type { Account } from "@/app/lib/accounts/store";
import { useSiteNames } from "@/app/lib/site-names/store";
import { modules, taskHref, tasks } from "@/app/lib/sql/course";
import { isTaskStarted, STORAGE_KEY } from "@/app/lib/sql/progress";
import { readStudentStudy } from "@/app/lib/sql/store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import { calculateLearningAnalytics, type LearningAnalyticsOptions } from "./analytics-metrics";
import { loadLearningFacts, type LearningFact } from "./analytics-source";
import styles from "./admin-overview-analytics.module.css";

type OverviewFilters = Omit<LearningAnalyticsOptions, "now">;
type OverviewModel = ReturnType<typeof calculateLearningAnalytics>;
type TaskRow = OverviewModel["tasks"][number];

const cards = [
  { key: "started", label: "Начали", Icon: UsersRound },
  { key: "solvedAny", label: "Решили хотя бы одно", Icon: CheckCheck },
  { key: "completed", label: "Завершили", Icon: Flag },
  { key: "inactive", label: "Пауза 7+ дней", Icon: Pause },
] as const;

const columns = [
  { key: "taskId", label: "Задание" },
  { key: "started", label: "Начали" },
  { key: "solved", label: "Решили" },
  { key: "medianSolveHours", label: "До решения" },
  { key: "medianAttempts", label: "Проверок" },
  { key: "lastBeforePause", label: "Последнее перед паузой" },
] as const;

const percent = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 0 });
const byTitle = new Intl.Collator("ru", { numeric: true });
const number = new Intl.NumberFormat("ru");

function duration(hoursToSolve: number | null) {
  if (hoursToSolve === null) return "—";
  const minutes = hoursToSolve * 60;
  if (minutes > 0 && minutes < 1) return "< 1 мин";
  const total = Math.round(minutes);
  if (total < 60) return `${total} мин`;
  const hours = Math.floor(total / 60);
  if (hours < 24) return `${hours} ч${total % 60 ? ` ${total % 60} мин` : ""}`;
  return `${Math.floor(hours / 24)} дн.${hours % 24 ? ` ${hours % 24} ч` : ""}`;
}

function ModuleCompletion({ rows }: { rows: OverviewModel["modules"] }) {
  const name = useSiteNames();
  return (
    <section className={styles.panel} aria-labelledby="analytics-modules">
      <header className={styles.panelHeader}>
        <h3 id="analytics-modules">Проходимость модулей</h3>
        <p>Сколько студентов решили все задания модуля из тех, кто его начал.</p>
      </header>
      <ul className={styles.moduleList}>
        {rows.map(({ moduleId, started, completed, completionRate }) => {
          return (
            <li className={styles.moduleRow} key={moduleId}>
              <span className={styles.moduleLabel}>{name(`module.${moduleId}`)}</span>
              <span className={styles.track} aria-hidden="true"><span style={{ width: `${(completionRate ?? 0) * 100}%` }} /></span>
              <span className={styles.moduleValue}>
                {completionRate === null ? "—" : percent.format(completionRate)} <small>({completed} из {started})</small>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Sort = { key: typeof columns[number]["key"]; direction: "ascending" | "descending" };

function TaskTable({ rows }: { rows: TaskRow[] }) {
  const name = useSiteNames();
  const [sort, setSort] = useState<Sort | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const direction = sort.direction === "ascending" ? 1 : -1;
      if (sort.key === "taskId") return direction * byTitle.compare(name(`task.${a.taskId}`), name(`task.${b.taskId}`));
      const first = a[sort.key];
      const second = b[sort.key];
      if (first === null) return second === null ? 0 : 1;
      if (second === null) return -1;
      return direction * (first - second);
    });
  }, [rows, sort, name]);

  function changeSort(key: Sort["key"]) {
    setSort((previous) => {
      if (previous?.key !== key) return { key, direction: key === "taskId" ? "ascending" : "descending" };
      return { key, direction: previous.direction === "ascending" ? "descending" : "ascending" };
    });
  }

  return (
    <section className={styles.panel} aria-labelledby="analytics-tasks">
      <header className={styles.panelHeader}>
        <h3 id="analytics-tasks">Аналитика заданий</h3>
        <p>Время до решения и число проверок — медианы по решившим. Низкая проходимость — меньше 50% при пяти и более начавших.</p>
      </header>
      <div className={styles.tableScroll} role="region" aria-labelledby="analytics-tasks" tabIndex={0}>
        <table className={styles.table} aria-labelledby="analytics-tasks">
          <thead><tr>
            {columns.map(({ key, label }) => {
              const order = sort?.key === key ? sort.direction : undefined;
              const Icon = order === "ascending" ? ArrowUp : order === "descending" ? ArrowDown : ArrowUpDown;
              return (
                <th key={key} scope="col" aria-sort={order}>
                  <button type="button" className={styles.sortButton} onClick={() => changeSort(key)}>
                    {label}<Icon size={13} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
          </tr></thead>
          <tbody>{sorted.map((row) => {
            const low = row.started >= 5 && row.solveRate !== null && row.solveRate < 0.5;
            return (
              <tr key={row.taskId}>
                <th scope="row"><Link className={styles.taskLink} href={taskHref(row.taskId)}>
                  {name(`task.${row.taskId}`)}<ArrowRight size={13} aria-hidden="true" />
                </Link></th>
                <td>{row.started}</td>
                <td>
                  <span className={low ? styles.low : undefined}>{row.solved} из {row.started}</span>
                  <small className={styles.cellNote}>
                    {row.solveRate !== null && percent.format(row.solveRate)}
                    {row.solveRate !== null && row.started < 5 && " · "}
                    {row.started < 5 ? "Мало данных" : low ? " · Низкая проходимость" : ""}
                  </small>
                </td>
                <td>{duration(row.medianSolveHours)}<small className={styles.cellNote}>Решений: {row.timedSolves}</small></td>
                <td>{row.medianAttempts === null ? "—" : number.format(row.medianAttempts)}</td>
                <td>{row.lastBeforePause}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </section>
  );
}

type LoadedFacts = {
  localStudents: Account[] | null;
  revision: number;
  asOf: number;
  facts: LearningFact[] | null;
};

// The offline practicum keeps each demo account's study history in this browser.
function readDemoFacts(students: Account[]): LearningFact[] {
  return students.flatMap(student => {
    const study = readStudentStudy(student.id);
    if (!study) throw new Error("Не удалось прочитать локальные учебные данные.");
    return tasks.flatMap(({ id }) => {
      const progress = study.progress[id];
      const history = study.history.filter(entry => entry.taskId === id);
      const started = isTaskStarted(study, id) || Boolean(progress?.attempts) || history.length > 0;
      if (!started) return [];
      const latest = history.reduce<string | null>((last, entry) =>
        !last || Date.parse(entry.date) > Date.parse(last) ? entry.date : last, null);
      return [{
        studentId: student.id, taskId: id, started,
        startedAt: progress?.startedAt ?? null, solvedAt: progress?.solvedAt ?? null, lastActivityAt: latest,
        attempts: Math.max(progress?.attempts ?? 0, history.filter(entry => entry.action === "check").length),
      }];
    });
  });
}

export default function AdminOverviewAnalytics({ students }: { students: Account[] }) {
  const name = useSiteNames();
  const localStudents = cloudEnabled ? null : students;
  const [filters, setFilters] = useState<OverviewFilters>({ moduleId: null, days: 30 });
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<LoadedFacts | null>(null);

  useEffect(() => {
    let current = true;
    async function load() {
      const asOf = Date.now();
      try {
        const facts = localStudents === null ? await loadLearningFacts() : readDemoFacts(localStudents);
        if (current) setLoaded({ localStudents, revision, asOf, facts });
      } catch {
        if (current) setLoaded({ localStudents, revision, asOf, facts: null });
      }
    }
    void load();
    return () => { current = false; };
  }, [localStudents, revision]);

  useEffect(() => {
    if (cloudEnabled) return;
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(STORAGE_KEY + ".account.")) setRevision(value => value + 1);
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const current = loaded?.localStudents === localStudents && loaded.revision === revision ? loaded : null;
  const model = useMemo(() => current?.facts && calculateLearningAnalytics(current.facts, { ...filters, now: current.asOf }), [current, filters]);

  return (
    <section className={styles.analytics} aria-labelledby="analytics-heading">
      <header className={styles.heading}>
        <h2 id="analytics-heading">Учебная аналитика</h2>
        <div className={styles.filters}>
          <label>Модуль
            <select value={filters.moduleId ?? ""} onChange={event => {
              const moduleId = event.target.value ? Number(event.target.value) : null;
              setFilters(previous => ({ ...previous, moduleId }));
            }}>
              <option value="">Весь практикум</option>
              {modules.map(({ id }) => <option key={id} value={id}>{name(`module.${id}`)}</option>)}
            </select>
          </label>
          <label>Период
            <select aria-describedby="analytics-period" value={filters.days ?? ""} onChange={event => {
              const days = event.target.value === "30" ? 30 : event.target.value === "90" ? 90 : null;
              setFilters(previous => ({ ...previous, days }));
            }}>
              <option value="30">30 дней</option><option value="90">90 дней</option><option value="">Всё время</option>
            </select>
          </label>
        </div>
      </header>
      <p id="analytics-period" className={styles.filterNote}>
        {!cloudEnabled && "Данные локального деморежима. "}
        Период отбирает студентов по дате начала всего практикума.
      </p>
      {!current ? <p className={styles.state} role="status">Загружаем учебную аналитику…</p>
        : !model ? <div className={styles.state} role="alert">
          Не удалось загрузить учебную аналитику.
          <button type="button" className={styles.retry} onClick={() => setRevision(value => value + 1)}>Повторить</button>
        </div>
        : <>
          <dl className={styles.cards}>{cards.map(({ key, label, Icon }) => (
            <div key={key}><dt><Icon size={16} aria-hidden="true" />{label}</dt><dd>{model.summary[key]}</dd></div>
          ))}</dl>
          {model.summary.started === 0
            ? <p className={styles.state} role="status">В этой выборке никто не начал обучение. Измените модуль или период.</p>
            : <>
              <ModuleCompletion rows={model.modules} />
              <TaskTable rows={model.tasks} />
            </>}
        </>}
    </section>
  );
}
