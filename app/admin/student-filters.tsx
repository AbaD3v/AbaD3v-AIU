import { Search } from "lucide-react";
import { useSiteNames } from "@/app/lib/site-names/store";
import { getTask, modules, tasks } from "@/app/lib/sql/course";
import {
  studentTopics,
  type StudentProgressFilter,
  type StudentTaskScope,
} from "./student-progress-scope";
import styles from "./student-panel.module.css";

type AccessFilter = "all" | "open" | "blocked";

export type StudentFilterValues = StudentTaskScope & {
  search: string;
  access: AccessFilter;
  progress: StudentProgressFilter;
};

export const defaultStudentFilters: StudentFilterValues = {
  search: "",
  access: "all",
  moduleId: null,
  taskId: "",
  topic: "",
  progress: "all",
};

export default function StudentFilters({ filters, onChange }: {
  filters: StudentFilterValues;
  onChange: (filters: StudentFilterValues) => void;
}) {
  const name = useSiteNames();
  const moduleTasks = tasks.filter((task) => task.module === filters.moduleId);

  return (
    <div className={styles.filters} role="group" aria-label="Фильтры студентов">
      <label className={`${styles.field} ${styles.searchField}`}>
        <span>{name("admin.search")}</span>
        <span className="search-input">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder={name("admin.searchPlaceholder")}
            value={filters.search}
            onChange={(event) => onChange({ ...filters, search: event.target.value })}
          />
        </span>
      </label>
      <label className={styles.field}>
        <span>Модуль</span>
        <select
          value={filters.moduleId ?? ""}
          onChange={(event) => {
            const moduleId = event.target.value ? Number(event.target.value) : null;
            const taskId = getTask(filters.taskId)?.module === moduleId ? filters.taskId : "";
            onChange({ ...filters, moduleId, taskId });
          }}
        >
          <option value="">Вся практика</option>
          {modules.map((module) => (
            <option key={module.id} value={module.id}>{name(`module.${module.id}`)}</option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Задание</span>
        <select
          disabled={filters.moduleId === null}
          value={filters.taskId}
          onChange={(event) => onChange({ ...filters, taskId: event.target.value })}
        >
          <option value="">{filters.moduleId === null ? "Выберите модуль" : name("common.allTasks")}</option>
          {moduleTasks.map((task) => (
            <option key={task.id} value={task.id}>{name(`task.${task.id}`)}</option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>SQL-тема</span>
        <select
          value={filters.topic}
          onChange={(event) => onChange({ ...filters, topic: event.target.value })}
        >
          <option value="">Все темы</option>
          {studentTopics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}
        </select>
      </label>
      <label className={styles.field}>
        <span>Прогресс</span>
        <select
          value={filters.progress}
          onChange={(event) => onChange({ ...filters, progress: event.target.value as StudentProgressFilter })}
        >
          <option value="all">Все</option>
          <option value="not-started">Не начали</option>
          <option value="in-progress">В процессе</option>
          <option value="completed">Завершили</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>{name("admin.access")}</span>
        <select
          value={filters.access}
          onChange={(event) => onChange({ ...filters, access: event.target.value as AccessFilter })}
        >
          <option value="all">{name("admin.allAccess")}</option>
          <option value="open">{name("admin.accessOpen")}</option>
          <option value="blocked">{name("admin.accessSuspended")}</option>
        </select>
      </label>
    </div>
  );
}
