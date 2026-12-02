import type { Task } from "./course";
import { createShopData, datasetIdOffset, shopData, starterShopData, tables, type Cell } from "./schema";

export const TRAINING_DATA_VERSION = 2;
export const MAX_TRAINING_CONFIG_BYTES = 450_000;

export type TrainingRows = Record<string, Cell[][]>;

export type TrainingDatabase = {
  names: Record<string, string>;
  rows: TrainingRows;
  dataVersion?: typeof TRAINING_DATA_VERSION;
};

export const defaultTrainingDatabase: TrainingDatabase = { names: {}, rows: {}, dataVersion: TRAINING_DATA_VERSION };
const identifiers = new Set(tables.flatMap(table => [table.name, ...table.fields.map(field => field.name)]));
const referencesByTable = new Map(tables.map(table => [table.name, table.fields.flatMap((field, index) =>
  field.reference ? [{ index, parent: field.reference.split(".")[0] }] : [],
)]));

export function maxTrainingRows(table: string) {
  return table === "order_items" ? 2000 : 1000;
}

export function databaseIdentifier(config: TrainingDatabase, name: string) {
  return Object.hasOwn(config.names, name) ? config.names[name] : name;
}

export function parseTrainingDatabase(value: unknown, baseline = shopData): TrainingDatabase {
  if (!value || typeof value !== "object" || !("names" in value) || !("rows" in value)
      || !value.names || typeof value.names !== "object" || Array.isArray(value.names)
      || !value.rows || typeof value.rows !== "object" || Array.isArray(value.rows)
      || ("dataVersion" in value && value.dataVersion !== TRAINING_DATA_VERSION)) {
    throw new Error("Некорректный формат учебной базы.");
  }

  const names: Record<string, string> = {};
  const used = new Set<string>();
  for (const [original, name] of Object.entries(value.names)) {
    if (!identifiers.has(original) || typeof name !== "string" || !/^[a-z][a-z0-9_]{0,47}$/.test(name)
        || name.startsWith("sqlite_") || (identifiers.has(name) && original !== name) || used.has(name)) {
      throw new Error(`Недопустимое или повторяющееся имя: ${String(name)}.`);
    }
    if (name !== original) names[original] = name;
    used.add(name);
  }

  const current = "dataVersion" in value;
  const rows = parseTrainingRows(value.rows);
  for (const [key, entries] of Object.entries(rows)) {
    const original = current ? baseline[key] : baseline[key].slice(0, starterShopData[key].length);
    if (JSON.stringify(entries) === JSON.stringify(original)) delete rows[key];
  }

  const config: TrainingDatabase = current ? { names, rows, dataVersion: TRAINING_DATA_VERSION } : { names, rows };
  if (new TextEncoder().encode(JSON.stringify(config)).length > MAX_TRAINING_CONFIG_BYTES) {
    throw new Error("Учебная база слишком большая. Сократите число строк или длину значений.");
  }
  return config;
}

function parseTrainingRows(value: object): TrainingRows {
  const rows: TrainingRows = {};
  for (const [key, entries] of Object.entries(value)) {
    const table = tables.find(item => item.name === key);
    if (!table || !Array.isArray(entries)) throw new Error(`Некорректные строки таблицы ${key}.`);
    const limit = maxTrainingRows(key);
    if (entries.length > limit) {
      throw new Error(`В таблице ${key} должно быть не больше ${limit} строк.`);
    }
    const ids = new Set<number>();
    for (const [index, row] of entries.entries()) {
      if (!Array.isArray(row) || row.length !== table.fields.length) {
        throw new Error(`${key}, строка ${index + 1}: число ячеек не совпадает со схемой.`);
      }
      for (const [column, field] of table.fields.entries()) {
        const cell: unknown = row[column];
        const valid = field.type === "TEXT"
          ? typeof cell === "string" && cell.length <= 2000
          : typeof cell === "number" && Number.isFinite(cell)
            && (field.type !== "INTEGER" || Number.isSafeInteger(cell))
            && (!field.key || (cell > 0 && cell <= 1_000_000_000));
        if (!valid) throw new Error(`${key}, строка ${index + 1}, ${field.name}: ожидается ${field.type}.`);
      }
      if (ids.has(row[0])) throw new Error(`${key}: повторяется ID ${row[0]}.`);
      ids.add(row[0]);
    }
    rows[key] = entries;
  }
  return rows;
}

export function parseTrainingDataset(value: unknown): TrainingRows {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Некорректный исходный набор учебной базы.");
  }
  const rows = parseTrainingRows(value);
  if (!tables.every(({ name }) => Object.hasOwn(rows, name))) {
    throw new Error("В наборе учебных данных отсутствует таблица.");
  }
  return rows;
}

function visibleRows(config: TrainingDatabase, baseline: TrainingRows) {
  if (config.dataVersion === TRAINING_DATA_VERSION || !Object.keys(config.rows).length) {
    return { ...baseline, ...config.rows };
  }
  // Unversioned publications replaced whole tables in the original small fixture.
  const visible: TrainingDatabase["rows"] = {};
  const generatedIds = new Map<string, Set<Cell>>();
  for (const { name } of tables) {
    const starterCount = starterShopData[name].length;
    const original = config.rows[name] ?? baseline[name].slice(0, starterCount);
    const reserved = new Set(original.map(row => row[0]));
    const references = referencesByTable.get(name) ?? [];
    const generated = baseline[name].slice(starterCount);
    const extras = generated.filter(row => !reserved.has(row[0])
      && references.every(({ index, parent }) => generatedIds.get(parent)?.has(row[index])));
    generatedIds.set(name, new Set(extras.map(row => row[0])));
    visible[name] = config.rows[name] || extras.length !== generated.length ? [...original, ...extras] : baseline[name];
  }
  return visible;
}

export function trainingRows(config: TrainingDatabase, variant = 0, datasets?: TrainingRows[]) {
  const baseline = datasets?.[0] ?? shopData;
  const visible = visibleRows(config, baseline);
  if (!variant) return visible;
  const originalVariant = datasets?.[variant] ?? createShopData(variant);
  if (!Object.keys(config.rows).length) return originalVariant;

  const data = { ...originalVariant };
  const shift = datasetIdOffset(variant);
  for (const table of tables) {
    const custom = visible[table.name];
    if (custom === baseline[table.name]) continue;
    const original = new Map(baseline[table.name].map(row => [row[0], row]));
    const hidden = new Map(data[table.name].map(row => [Number(row[0]) - shift, row]));
    const customIds = new Set(custom.map(row => row[0]));
    const revised = custom.map(row => {
      const base = original.get(row[0]);
      const alternate = hidden.get(Number(row[0]));
      return row.map((cell, index) => {
        if (base && alternate && cell === base[index]) return alternate[index];
        return table.fields[index].key ? Number(cell) + shift : cell;
      });
    });
    for (const [id, row] of hidden) {
      if (!original.has(id) && !customIds.has(id)) revised.push(row);
    }
    data[table.name] = revised;
  }

  // Retain the base reference when a hidden variant points to a removed parent.
  // Variant-only rows can be omitted when their parent no longer exists.
  for (const table of tables) {
    const tableReferences = referencesByTable.get(table.name) ?? [];
    if (!tableReferences.length) continue;
    const base = new Map(visible[table.name].map(row => [Number(row[0]) + shift, row]));
    const references = tableReferences.map(({ index, parent }) =>
      ({ index, ids: new Set(data[parent].map(row => row[0])) }));
    data[table.name] = data[table.name].flatMap(row => {
      if (references.every(({ index, ids }) => ids.has(row[index]))) return [row];
      const original = base.get(Number(row[0]));
      if (!original) return [];
      const revised = row.slice();
      for (const { index, ids } of references) {
        if (!ids.has(row[index])) revised[index] = Number(original[index]) + shift;
      }
      return [revised];
    });
  }
  return data;
}

export function trainingTables(config: TrainingDatabase) {
  return tables.map(table => ({
    ...table,
    originalName: table.name,
    name: databaseIdentifier(config, table.name),
    description: renameText(table.description, config),
    fields: table.fields.map(field => ({
      ...field,
      name: databaseIdentifier(config, field.name),
      reference: field.reference?.split(".").map(part => databaseIdentifier(config, part)).join("."),
    })),
  }));
}

export function renameText(text: string, config: TrainingDatabase) {
  return text.replace(/[a-z_][a-z0-9_]*/gi, word => databaseIdentifier(config, word));
}

export function trainingSql(sql: string, config: TrainingDatabase) {
  // Preserve literals, comments and already quoted tokens in course snippets.
  return sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|[a-z_][a-z0-9_]*/gi, token => {
    const name = databaseIdentifier(config, token.toLowerCase());
    return name === token.toLowerCase() ? token : `"${name}"`;
  });
}

export function trainingTask(task: Task, config: TrainingDatabase): Task {
  return {
    ...task,
    tables: task.tables.map(name => databaseIdentifier(config, name)),
    columns: task.columns.map(name => databaseIdentifier(config, name)),
    starter: trainingSql(task.starter, config),
    example: trainingSql(task.example, config),
    solution: trainingSql(task.solution, config),
    description: renameText(task.description, config),
    requirement: renameText(task.requirement, config),
    theory: renameText(task.theory, config),
    explanation: renameText(task.explanation, config),
    hints: task.hints.map(hint => renameText(hint, config)),
  };
}
