import type { Cell } from "./schema";

const profiles = [
  { seed: 0x1df785a1, start: "2026-01-01", days: 90, buyers: 166, completed: 76, category: 0 },
  { seed: 0x731ce683, start: "2026-02-17", days: 58, buyers: 148, completed: 65, category: 1 },
  { seed: 0x617fa027, start: "2025-11-25", days: 125, buyers: 171, completed: 82, category: 2 },
  { seed: 0x274d99c5, start: "2026-03-08", days: 28, buyers: 155, completed: 72, category: 3 },
  { seed: 0x314ea6db, start: "2025-01-01", days: 505, buyers: 176, completed: 80, category: 4 },
  { seed: 0x310dae47, start: "2026-04-15", days: 87, buyers: 136, completed: 61, category: 5 },
  { seed: 0x133227b9, start: "2026-01-03", days: 90, buyers: 159, completed: 78, category: 4 },
  { seed: 0x7fb148fb, start: "2025-12-10", days: 51, buyers: 164, completed: 85, category: 2 },
];
export const DATASET_COUNT = profiles.length;

const catalog = [
  { category: "Аксессуары", types: ["USB-C хаб", "Клавиатура", "Мышь", "Коврик", "Подставка"], min: 8, max: 160 },
  { category: "Аудио", types: ["Наушники", "Колонка", "Микрофон", "Гарнитура"], min: 22, max: 310 },
  { category: "Экраны", types: ["Монитор 24″", "Монитор 27″", "Монитор 32″"], min: 155, max: 680 },
  { category: "Для дома", types: ["Настольная лампа", "Таймер", "Увлажнитель", "Умная розетка"], min: 14, max: 125 },
  { category: "Компьютеры", types: ["Ноутбук", "Мини-ПК", "Рабочая станция"], min: 420, max: 1650 },
  { category: "Хранение данных", types: ["Внешний SSD", "Карта памяти", "Флеш-накопитель"], min: 12, max: 250 },
];
const brands = ["Vela", "Nord", "Linea", "Orbit", "Vector", "Terra", "Pixel"];
const cities = ["Москва", "Казань", "Пермь", "Самара", "Томск", "Омск", "Уфа", "Тула", "Тюмень", "Воронеж"];
const firstNames = [
  ["Алина", "Елена", "Дарья", "Мария", "Нина", "Вера", "Ольга", "Ирина", "Юлия", "София"],
  ["Алексей", "Иван", "Павел", "Роман", "Антон", "Михаил", "Глеб", "Илья", "Денис", "Никита"],
];
const lastNames = ["Волков", "Соколов", "Смирнов", "Кузнецов", "Орлов", "Морозов", "Зайцев", "Попов", "Белов", "Павлов", "Ковалёв", "Козлов"];
const dayMs = 86_400_000;

function randomInteger(seed: number) {
  let state = seed;
  return (min: number, max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return min + (state >>> 0) % (max - min + 1);
  };
}

function dateAt(start: number, day: number) {
  return new Date(start + day * dayMs).toISOString().slice(0, 10);
}

type Product = [number, string, string, number, number, number];
type Order = [number, number, string, "completed" | "pending" | "cancelled"];

export function appendShopRows(data: Record<string, Cell[][]>, variant: number) {
  const profile = profiles[variant];
  if (!profile) throw new RangeError("Неизвестный набор учебных данных.");
  const number = randomInteger(profile.seed);
  const pick = <T>(values: readonly T[]): T => values[number(0, values.length - 1)];
  // Generated rows form a separate set of relationships so old publications can be expanded.
  const firstId = 1001;
  const products = Array.from({ length: 120 - data.products.length }, (_, index): Product => {
    const family = number(1, 100) <= 25 ? catalog[profile.category] : pick(catalog);
    const model = 101 + index;
    const price = number(family.min * 4, family.max * 4) / 4;
    return [
      firstId + index, `${pick(family.types)} ${pick(brands)} ${model}`, family.category,
      variant === 0 && price === 100 ? 100.25 : price,
      number(1, 100) <= 13 ? 0 : number(1, 95),
      number(1, 100) <= 90 ? 1 : 0,
    ];
  });
  if (variant === 3) {
    const tiedProducts = products.filter((product) => product[2] === "Компьютеры").slice(0, 4);
    for (const product of tiedProducts) {
      product[3] = 1699;
      product[5] = 1;
    }
  }
  data.products.push(...products);

  const start = Date.parse(profile.start);
  const regionalCity = cities[variant];
  for (let index = 0; data.customers.length < 200; index++) {
    const masculine = number(0, 1);
    const name = `${pick(firstNames[masculine])} ${pick(lastNames)}${masculine ? "" : "а"}`;
    const city = number(1, 100) <= 24 ? regionalCity : pick(cities);
    data.customers.push([firstId + index, name, city, dateAt(start, -number(7, 430))]);
  }

  // Reserve two buyers for equal high-value totals in one hidden set.
  const tieCount = variant === 6 ? 2 : 0;
  const orderCount = 500 - data.orders.length;
  const ordinaryOrders = orderCount - tieCount;
  const orders = Array.from({ length: orderCount }, (_, index): Order => {
    const roll = number(1, 100);
    const buyer = index >= ordinaryOrders ? profile.buyers - (orderCount - index)
      : number(1, 100) <= 26 ? number(0, 31) : number(0, profile.buyers - tieCount - 1);
    return [
      firstId + index, firstId + buyer, dateAt(start, number(0, profile.days - 1)),
      index >= ordinaryOrders || roll <= profile.completed ? "completed"
        : roll <= profile.completed + 14 ? "pending" : "cancelled",
    ];
  });
  data.orders.push(...orders);

  const itemCounts = orders.map(() => 1);
  for (let extra = 1200 - data.order_items.length - orderCount; extra > 0; extra--) {
    itemCounts[number(0, ordinaryOrders - 1)]++;
  }
  const sellable = products.slice(0, -5 - variant);
  const bulkProduct = sellable.find((product) => product[2] === "Компьютеры") ?? sellable[0];
  let itemId = firstId;
  const totals = orders.map(([id], index) => {
    let total = 0;
    const selected = new Set<number>();
    for (let item = 0; item < itemCounts[index]; item++) {
      let product = index < ordinaryOrders ? pick(sellable) : bulkProduct;
      while (selected.has(product[0])) product = pick(sellable);
      selected.add(product[0]);
      const quantity = index < ordinaryOrders ? number(1, 100) <= 75 ? 1 : number(2, 4) : 50;
      const price = index < ordinaryOrders ? Math.round(product[3] * number(85, 110) / 25) / 4 : 950;
      data.order_items.push([itemId++, id, product[0], quantity, price]);
      total += quantity * price;
    }
    return total;
  });

  // Most completed orders are paid. The rest include unpaid, failed, and split payments.
  const candidates = orders.map((order, index) => ({
    order, total: totals[index], priority: number(0, 999) + (order[3] === "completed" ? 1000 : 0),
  })).filter((_, index) => index % (11 + variant) !== 0);
  candidates.sort((a, b) => b.priority - a.priority);
  let paymentId = firstId;
  for (const { order: [id, , orderedAt, status], total } of candidates) {
    if (data.payments.length >= 400) break;
    const paidAt = dateAt(Date.parse(orderedAt), number(0, 3));
    const roll = number(1, 100);
    const addPayment = (amount: number, outcome: "success" | "failed") => {
      data.payments.push([paymentId++, id, amount, outcome, paidAt]);
    };
    const split = Math.floor(total * 2) / 4;
    if (status === "cancelled" || roll <= (status === "pending" ? 65 : 4)) {
      addPayment(total, "failed");
    } else if (status === "pending" || roll <= 10) {
      addPayment(split, "success");
    } else if (roll <= 28 && data.payments.length < 399) {
      addPayment(split, "success");
      addPayment(total - split, "success");
    } else {
      addPayment(total, "success");
    }
  }
}
