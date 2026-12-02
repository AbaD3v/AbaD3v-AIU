"use client";
import { refreshCloudNames, useNameDefaults, useNamesLoadStatus, useNameValues, useSiteNames } from "@/app/lib/site-names/store";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Search } from "lucide-react";
import { taskHref } from "@/app/lib/sql/course";
import { resolveReferenceCards } from "@/app/lib/sql/reference";
import { useTrainingDatabase } from "@/app/lib/sql/training-database-store";
import { cloudEnabled } from "@/app/lib/supabase/client";
import { PageHeading } from "@/app/components/sql/ui";

export default function ReferencePage() {
  const name = useSiteNames();
  const { config } = useTrainingDatabase();
  const loadStatus = useNamesLoadStatus();
  const values = useNameValues();
  const defaults = useNameDefaults();
  const [search, setSearch] = useState("");
  const cards = resolveReferenceCards(values, config, defaults);
  const query = search.trim().toLocaleLowerCase("ru");
  const selected = cards.filter(({ card }) =>
    `${card.tags} ${card.title} ${card.theory} ${card.example}`
      .toLocaleLowerCase("ru")
      .includes(query),
  );
  const orderSteps = name("reference.orderSteps").split("\n").filter(Boolean);
  const orderExplanation = name("reference.orderExplanation");
  const unavailable = cloudEnabled && loadStatus === "ready" && !cards.length;
  return (
    <div className="page reference-page">
      <PageHeading
        eyebrow={name("reference.eyebrow")}
        title={name("reference.heading") || name("nav.reference")}
        description={name("reference.description")}
      />
      {cards.length > 0 && <div className="reference-toolbar">
        <label className="search-input">
          <Search size={17} />
          <input
            aria-label={name("reference.search") || "Поиск"}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={name("reference.searchPlaceholder")}
          />
        </label>
        {name("reference.dialect") && <span>
          <BookOpen size={15} />
          {name("reference.dialect")}
        </span>}
      </div>}
      {(orderSteps.length > 0 || orderExplanation) && <div className="query-order">
        <span>{name("reference.order")}</span>
        <div>
          {orderSteps.map((step, i) => (
            <span key={`${i}:${step}`}>
              {i > 0 && <i>→</i>}
              <code>{step}</code>
            </span>
          ))}
        </div>
        <p>{orderExplanation}</p>
      </div>}
      {!cloudEnabled && <p>Для просмотра справочника подключите Supabase.</p>}
      {loadStatus === "loading" && <p role="status">Загружаем справочник…</p>}
      {(loadStatus === "error" || unavailable) && <div role="alert">
        <p>{unavailable ? "В Supabase пока нет опубликованных карточек."
          : cards.length ? "Не удалось обновить справочник. Показана последняя загруженная версия."
          : "Не удалось загрузить справочник."}</p>
        <button type="button" className="button button-secondary" onClick={() => void refreshCloudNames()}>
          Повторить загрузку справочника
        </button>
      </div>}
      <div className="reference-grid">
        {selected.map(({ task, number, card }) => (
          <article className="reference-card" key={task.id}>
            <div>
              <span className="reference-number">
                {String(number).padStart(2, "0")}
              </span>
              <span className="reference-tags">{card.tags}</span>
            </div>
            <h2>{card.title}</h2>
            <p style={{ whiteSpace: "pre-wrap" }}>{card.theory}</p>
            <pre className="code-snippet">{card.example}</pre>
            <Link className="text-link" href={taskHref(task.id)}>
              {name("reference.tryTask") || name("database.toTask")}
              <ArrowUpRight size={15} />
            </Link>
          </article>
        ))}
      </div>
      {cards.length > 0 && !selected.length && (
        <div className="empty-state">
          <Search size={28} />
          <h3>{name("reference.empty") || "Ничего не найдено"}</h3>
          <p>Попробуйте название SQL-команды или другую формулировку.</p>
          <button
            className="button button-secondary"
            onClick={() => setSearch("")}
          >
            {name("common.clearSearch")}
          </button>
        </div>
      )}
    </div>
  );
}
