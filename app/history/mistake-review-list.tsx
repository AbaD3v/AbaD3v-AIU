import Link from "next/link";
import { ArrowUpRight, History } from "lucide-react";
import RestoreQuery from "@/app/components/sql/restore-query";
import { useSiteNames } from "@/app/lib/site-names/store";
import { getTask, taskHref } from "@/app/lib/sql/course";
import type { StudyState } from "@/app/lib/sql/progress";
import { getMistakeReviewEntries } from "./mistake-review";
import styles from "./mistake-review.module.css";

const attemptTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export default function MistakeReviewList({ study }: {
  study: Pick<StudyState, "history" | "progress">;
}) {
  const name = useSiteNames();
  const entries = getMistakeReviewEntries(study);
  if (entries.length === 0) {
    const hasHistory = study.history.length > 0;
    return (
      <div className={`empty-state ${styles.empty}`}>
        <History size={35} aria-hidden="true" />
        <h2>{hasHistory ? "Нет заданий для работы над ошибками" : "Пока нет попыток"}</h2>
        <p>Здесь появятся незавершённые задания, в которых последняя проверка не прошла.</p>
        <Link href="/" className="button button-primary">
          {name("history.openPractice")}
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <ul className={styles.list} aria-label="Задания для работы над ошибками">
      {entries.map((entry) => {
        const task = getTask(entry.taskId);
        if (!task) return null;
        return (
          <li className={styles.card} key={task.id}>
            <div className={styles.meta}>
              <span>{name(`module.${task.module}`)}</span>
              <time dateTime={entry.date}>{attemptTime.format(new Date(entry.date))}</time>
            </div>
            <h2>{name(`task.${task.id}`)}</h2>
            <p className={styles.message}>{entry.error?.trim() || name("history.checkFailed")}</p>
            <div className={styles.actions}>
              <Link href={taskHref(task.id)} className="button button-secondary">
                Открыть задание
              </Link>
              <RestoreQuery
                key={entry.id}
                taskId={task.id}
                sql={entry.sql}
                navigate
                confirmSavedDraft
                className="button button-secondary"
              >
                Восстановить попытку
              </RestoreQuery>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
