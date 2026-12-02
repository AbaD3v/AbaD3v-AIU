# Подключение `sql-assistant`

## Supabase и Groq

1. Примените [миграцию лимита запросов](../../migrations/20261202104559_sql_assistant_rate_limit.sql) к проекту Supabase после существующих миграций CodeProof. Если они были применены через SQL Editor, выполните там и этот файл. Для проекта с историей миграций CLI используйте обычный процесс проекта.
2. В Supabase Dashboard добавьте секреты Edge Function `GROQ_API_KEY` и `GROQ_MODEL`. В `GROQ_MODEL` укажите ID модели Groq, поддерживающей JSON Object Mode. Оба значения читаются на стороне функции. [Секреты Edge Functions](https://supabase.com/docs/guides/functions/secrets), [JSON Object Mode Groq](https://console.groq.com/docs/structured-outputs#json-object-mode).
3. Из корня репозитория разверните функцию с включённой проверкой JWT. Команда ниже использует синтаксис Supabase CLI v3. [Развёртывание Edge Functions](https://supabase.com/docs/guides/functions/deploy), [проверка JWT](https://supabase.com/docs/guides/functions/auth-headers).

```sh
assistant_project_ref="your-project-ref"
supabase functions deploy sql-assistant --remote="$assistant_project_ref" --use-api
```

Edge Runtime предоставляет URL и ключи проекта Supabase. Профиль с действующим доступом может пользоваться подсказками и предложенными вопросами. Для генерации тестов и упражнений профиль должен иметь роль `admin`. Лимит общий для всех режимов и составляет 20 запросов на аккаунт за 10 минут с первого запроса в этом окне. Прошедшие проверку запросы учитываются и при сбое Groq. Таймаут Groq составляет 15 секунд.

## Вызов из приложения

```ts
const { data: response, error } = await getSupabase().functions.invoke("sql-assistant", {
  body: {
    mode: "ask",
    context: {
      taskId: "premium-products",
      taskText: "Найдите активные товары дороже 100.",
      schema: "products(id, name, price, is_active)",
      sql: "SELECT name FROM products",
      question: "Как отобрать строки по цене?",
    },
  },
});

if (!error) {
  console.log(response.data.text);
}
```

Успешный HTTP-ответ содержит объект `{ data: ... }`. Ошибки обработчика возвращают `{ error: { code, message } }` с HTTP-статусом. В Supabase JS тело HTTP-ошибки доступно через `FunctionsHttpError.context`. Статус 429 дополнительно содержит заголовок `Retry-After` в секундах. [Ошибки Edge Functions в Supabase JS](https://supabase.com/docs/guides/functions/error-handling).

| Режим | Поля `context` | Поля `data` |
| --- | --- | --- |
| `explain-error` | `taskId`, `taskText`, `schema`, `sql`, `feedback` | `text` |
| `ask` | `taskId`, `taskText`, `schema`, `sql`, `question` | `text` |
| `suggest-question` | `taskId`, `taskText`, `schema`, `sql`, необязательное `feedback` для текущего SQL | `question` |
| `review-quiz` | `taskId`, `mistakes` с полями `question`, `given`, `correct` | `text` |
| `generate-quiz` | `taskId`, `taskText`, `schema`, `topic`, `difficulty`, `count` | `questions` с полями `prompt`, `options`, `correctIndex`, `explanation` |
| `generate-exercise` | `schema`, `topic`, `difficulty` | `statement`, `hints`, `solutionSql`, `explanation` |

Контекст передаётся строками, кроме массивов и целого `count` от 1 до 10. В `schema` перечислите таблицы и столбцы текстом. `ask`, `explain-error` и `suggest-question` также принимают схему студенческого редактора вида `{ products: ["id", "price"] }` и преобразуют её в текст. В `ask` и `suggest-question` поле `sql` может быть пустой строкой. Предложенный вопрос возвращается одной строкой до 160 символов. Для разбора передавайте от 1 до 100 ошибок с текстом вопроса и вариантов ответа. Уровень выбирается из `easy`, `medium`, `hard`. Индекс правильного ответа начинается с нуля, `options` и `hints` — массивы строк. Максимальный размер тела запроса составляет 128 КиБ.

## Проверка

Тесты обработчика подменяют ответы Supabase и Groq. Для них не требуются секреты.

```sh
deno check --config supabase/functions/sql-assistant/deno.json supabase/functions/sql-assistant/index.ts
deno test --config supabase/functions/sql-assistant/deno.json supabase/functions/sql-assistant/index.test.mjs
```

На локальной базе Supabase с применёнными миграциями проверьте SQL-лимит и права ролей. Скрипт откатывает свои тестовые записи.

```sh
supabase db query --file supabase/functions/sql-assistant/rate-limit.test.sql
```

После настройки Groq вызовите все шесть режимов в тестовом проекте с сессиями студента и администратора. Проверьте форматы ответов выбранной модели, отклонение генерации тестов и упражнений для студента и отображение ошибок на клиенте. Для появления предложенных вопросов после обновления сайта разверните новую версию `sql-assistant`.
