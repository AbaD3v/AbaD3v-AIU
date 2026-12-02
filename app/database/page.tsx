"use client";
import { useSiteNames } from "@/app/lib/site-names/store";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Database,
  GitBranch,
  KeyRound,
  Search,
  Table2,
} from "lucide-react";
import { trainingTables, trainingRows, type TrainingRows } from "@/app/lib/sql/training-database";
import { DATASET_COUNT } from "@/app/lib/sql/schema";
import { reloadTrainingDatabase, useTrainingDatabase } from "@/app/lib/sql/training-database-store";
import { tasks, taskHref } from "@/app/lib/sql/course";
import { DataTable, PageHeading, DatabaseBadge } from "@/app/components/sql/ui";

const pageSize = 50;

export default function DatabasePage() {
  const name = useSiteNames();
  const { baseline, config, status } = useTrainingDatabase();
  const tables = useMemo(() => trainingTables(config), [config]);
  const shopData = useMemo<TrainingRows>(() => status === "ready" || baseline
    ? trainingRows(config, 0, baseline ? [baseline] : undefined)
    : {}, [baseline, config, status]);
  const [selected, setSelected] = useState("products");
  const [tab, setTab] = useState("data");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const table = tables.find((item) => item.originalName === selected)!;
  const search = query.trim().toLocaleLowerCase("ru");
  const tableRows = shopData[selected] ?? [];
  const rows = search ? tableRows.filter((row) =>
    row.some((value) => String(value ?? "").toLocaleLowerCase("ru").includes(search)),
  ) : tableRows;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const rowOffset = currentPage * pageSize;
  const task = tasks.find((item) => item.tables.includes(selected))!;
  return (
    <div className="page">
      <PageHeading
        eyebrow={name("database.eyebrow")}
        title={name("database.heading")}
        description="Все задания используют эту базу. Изучи таблицы, значения и связи между ними."
      >
        <DatabaseBadge />
      </PageHeading>
      {status === "loading" && <p role="status">Загружаем учебную базу…</p>}
      {status === "error" && (
        <div className="notice-banner" role="status">
          Не удалось загрузить опубликованную версию.{" "}
          <button className="button button-secondary" type="button" onClick={reloadTrainingDatabase}>Повторить</button>
        </div>
      )}
      <div className="database-overview">
        <div>
          <Database size={23} />
          <span>
            <strong>{name("common.databaseFile")}</strong>
            <small>{name("database.shop")}</small>
          </span>
        </div>
        <span>
          <strong>{tables.length}</strong> {name("database.tableCount")}
        </span>
        <span>
          <strong>
            {Object.values(shopData).reduce(
              (sum, rows) => sum + rows.length,
              0,
            )}
          </strong>{" "}
          {name("database.rowCount")}
        </span>
        <span className="database-period">Январь — март 2026</span>
      </div>
      <div className="segmented-control">
        <button
          className={tab === "data" ? "active" : ""}
          onClick={() => setTab("data")}
        >
          <Table2 size={15} />
          {name("database.dataTab")}
        </button>
        <button
          className={tab === "schema" ? "active" : ""}
          onClick={() => setTab("schema")}
        >
          <GitBranch size={15} />
          {name("database.schemaTab")}
        </button>
      </div>
      {tab === "data" ? (
        <div className="database-layout">
          <aside className="table-list">
            {tables.map((item) => (
              <button
                key={item.name}
                className={selected === item.originalName ? "active" : ""}
                onClick={() => {
                  setSelected(item.originalName);
                  setQuery("");
                  setPage(0);
                }}
              >
                <Table2 size={17} />
                <span>
                  <strong>{item.name}</strong>
                  <small>{name(`table.${item.originalName}`)}</small>
                </span>
                <span>{shopData[item.originalName]?.length ?? 0}</span>
              </button>
            ))}
            <p>
              <KeyRound size={13} />
              Первичный ключ однозначно определяет каждую строку.
            </p>
          </aside>
          <section className="table-inspector">
            <div className="inspector-heading">
              <div>
                <span className="eyebrow">{name(`table.${table.originalName}`)}</span>
                <h2>{table.name}</h2>
                <p>{table.description}</p>
              </div>
              <Link
                className="button button-secondary"
                href={taskHref(task.id)}
              >
                {name("database.toTask")}
                <ArrowRight size={15} />
              </Link>
            </div>
            <div className="field-list">
              {table.fields.map((field) => (
                <div key={field.name}>
                  <span>
                    {field.key === "pk" ? (
                      <KeyRound size={12} />
                    ) : field.key === "fk" ? (
                      <GitBranch size={12} />
                    ) : (
                      <span className="field-dot" />
                    )}
                  </span>
                  <code>{field.name}</code>
                  <span>{field.type}</span>
                  <p>
                    {field.description}
                    {field.reference && <small> → {field.reference}</small>}
                  </p>
                </div>
              ))}
            </div>
            <div className="table-search-row">
              <span>
                {rows.length} из {tableRows.length} строк
              </span>
              <label className="search-input">
                <Search size={15} />
                <input
                  aria-label={name("database.search")}
                  placeholder={name("database.search")}
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setPage(0); }}
                />
              </label>
            </div>
            <DataTable
              columns={table.fields.map((field) => field.name)}
              rows={rows.slice(rowOffset, rowOffset + pageSize)}
              rowOffset={rowOffset}
              caption={name(`table.${table.originalName}`)}
            />
            {pages > 1 && (
              <nav className="table-search-row" aria-label="Страницы таблицы">
                <span role="status">Страница {currentPage + 1} из {pages}</span>
                <div>
                  <button type="button" className="button button-secondary" disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}>{name("common.back")}</button>{" "}
                  <button type="button" className="button button-secondary" disabled={currentPage + 1 === pages}
                    onClick={() => setPage(currentPage + 1)}>Далее</button>
                </div>
              </nav>
            )}
          </section>
        </div>
      ) : (
        <>
          <div className="relationship-intro">
            <GitBranch size={21} />
            <p>
              Покупатель создаёт заказы. Заказ содержит позиции и платежи.
              Каждая позиция ссылается на товар.
            </p>
          </div>
          <div className="schema-grid">
            {tables.map((item) => (
              <button
                key={item.name}
                className="schema-card"
                onClick={() => {
                  setSelected(item.originalName);
                  setTab("data");
                  setQuery("");
                  setPage(0);
                }}
              >
                <div>
                  <Table2 size={17} />
                  <strong>{name(`table.${item.originalName}`)}</strong>
                  <span>{shopData[item.originalName]?.length ?? 0}</span>
                </div>
                <p><code>{item.name}</code></p>
                {item.fields.map((field) => (
                  <p key={field.name}>
                    <span>
                      {field.key === "pk" && <KeyRound size={11} />}
                      {field.key === "fk" && <GitBranch size={11} />}
                      {field.name}
                    </span>
                    <small>{field.reference ?? field.type}</small>
                  </p>
                ))}
                <span className="schema-card-action">
                  {name("database.viewData")}
                  <ArrowRight size={13} />
                </span>
              </button>
            ))}
          </div>
          <div className="relationship-list">
            {tables.flatMap((item) =>
              item.fields
                .filter((field) => field.reference)
                .map((field) => (
                  <div key={item.name + field.name}>
                    <code>
                      {item.name}.{field.name}
                    </code>
                    <span>{name("database.relationship")}</span>
                    <code>{field.reference}</code>
                  </div>
                )),
            )}
          </div>
        </>
      )}
      <p className="data-disclaimer">
        Все записи вымышлены. Суммы — в условных единицах. При проверке
        используются ещё {DATASET_COUNT - 1} наборов с изменёнными данными.
      </p>
    </div>
  );
}
