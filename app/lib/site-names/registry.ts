import { modules, tasks } from "../sql/course";
import { tables } from "../sql/schema";
import { checkFeedbackNames } from "../sql/check-feedback";
import { catalogModuleFields, catalogTextDefaults } from "./practice-catalog";
import { lessonContentGroups, lessonInterfaceNames } from "./practice-lesson";

export const staticNames = {
  ...checkFeedbackNames,
  ...catalogTextDefaults,
  ...lessonInterfaceNames,
  "admin.practiceContent": "Материалы практикума",
  "admin.practiceContentIntro": "Редактируйте задания, подсказки, теорию и тексты каталога.",
  "site.name": "CodeProof SQL",
  "site.subtitle": "SQL ПРАКТИКУМ",
  "site.tabTagline": "практикум по анализу данных",

  "nav.admin": "Админ-панель",
  "nav.profile": "Мой прогресс",
  "nav.skip": "К содержимому",
  "nav.region": "Навигация",
  "nav.closeMenu": "Закрыть меню",
  "nav.main": "Основная навигация",
  "nav.learning": "ОБУЧЕНИЕ",
  "nav.tools": "ИНСТРУМЕНТЫ",
  "nav.progressTitle": "Шаг за шагом",
  "nav.viewProgress": "Посмотреть прогресс",
  "nav.about": "О проекте",
  "nav.openMenu": "Открыть меню",
  "nav.breadcrumb": "Рабочее пространство",
  "nav.storageUnavailable": "Сохранение недоступно",
  "nav.localProgress": "Прогресс в этом браузере",
  "nav.cloudProgress": "Сохранено в Supabase",
  "nav.progressWarning": "Открыть прогресс →",
  "nav.catalog": "Практикум",
  "nav.database": "База магазина",
  "nav.reference": "Справочник SQL",
  "nav.history": "История запросов",
  "nav.notes": "Мои заметки",
  "nav.account": "Аккаунт",
  "nav.guest": "Гость",

  "common.roleAdmin": "Администратор",
  "common.roleStudent": "Студент",
  "common.solved": "Решено",
  "common.cancel": "Отмена",
  "common.viewResults": "Посмотреть результаты",
  "common.querySuccess": "Запрос выполнен",
  "common.minutes": "мин",
  "common.clearSearch": "Очистить поиск",
  "common.allTasks": "Все задания",
  "common.inProgress": "В процессе",
  "common.delete": "Удалить",
  "common.replaceDraft": "Заменить текущий черновик?",
  "common.downloadDraft": "Скачать черновик",
  "common.replaceQuery": "Заменить запрос",
  "common.notStarted": "Не начато",
  "common.resultTable": "Таблица результатов",
  "common.rowNumber": "Номер строки",
  "common.noRows": "Нет строк",
  "common.close": "Закрыть",
  "common.back": "Назад",
  "common.restore": "Восстановить",
  "common.toEditor": "В редактор",
  "common.databaseFile": "shop.db",
  "common.easy": "Начальный",
  "common.medium": "Средний",
  "common.advanced": "Продвинутый",

  "catalog.eyebrow": "УЧЕБНАЯ ЛАБОРАТОРИЯ",
  "catalog.courseBadge": "Практический курс",
  "catalog.continueRegion": "Продолжить обучение",
  "catalog.completedEyebrow": "ОТЛИЧНАЯ РАБОТА — КУРС ПРОЙДЕН",
  "catalog.continueEyebrow": "ПРОДОЛЖАЕМ С ТОГО ЖЕ МЕСТА",
  "catalog.startEyebrow": "БОЛЬШИЕ ВЫВОДЫ НАЧИНАЮТСЯ С МАЛЕНЬКОГО ЗАПРОСА",
  "catalog.completedHeading": "Все 15 задач решены.",
  "catalog.resume": "Продолжить практику",
  "catalog.start": "Начать практику",
  "catalog.taskCount": "практических задач",
  "catalog.tableCount": "связанных таблиц",
  "catalog.timePerTask": "на одно задание",
  "catalog.progress": "твой прогресс",
  "catalog.program": "Программа практикума",
  "catalog.moduleCount": "5 модулей",
  "catalog.searchPlaceholder": "Найти задание или SQL-команду",
  "catalog.search": "Поиск заданий",
  "catalog.statusFilter": "Статус заданий",
  "catalog.statusNew": "Не начаты",
  "catalog.statusDone": "Решены",
  "catalog.modules": "Модули",
  "catalog.allModules": "Все темы",
  "catalog.empty": "Задания не найдены",
  "catalog.clearFilters": "Сбросить фильтры",
  "catalog.databaseEyebrow": "УЧЕБНЫЙ ПРОЕКТ",
  "catalog.exploreDatabase": "Исследовать базу",
  "catalog.referenceHeading": "Забыл синтаксис?",
  "catalog.openReference": "Открыть справочник",
  "catalog.tip": "МАЛЕНЬКИЙ СОВЕТ",
  "catalog.footerTagline": "Учись на практике.",
  "catalog.aboutLink": "Как устроен практикум",
  "catalog.heading": "От первого SELECT до анализа продаж.",
  "catalog.startHeading": "Твоя первая работа с настоящими данными.",
  "catalog.databaseHeading": "Данные одного интернет-магазина.",
  "catalog.heroSqlFile": "first_query.sql",
  "catalog.heroSql": "SELECT name, price\nFROM products\nWHERE price > 100;",

  "practice.sqlQuery": "SQL-запрос",
  "practice.editor": "Редактор SQL",
  "practice.task": "Задание",
  "practice.restart": "Пройти заново",
  "practice.previousTask": "Предыдущее задание",
  "practice.nextTask": "Следующее задание",
  "practice.info": "Информация о задании",
  "practice.assistantToggle": "ИИ-помощник",
  "practice.assistantTitle": "Помощник по SQL",
  "practice.assistantClose": "Закрыть помощник",
  "practice.assistantQuestion": "Задать вопрос",
  "practice.assistantSend": "Отправить",
  "practice.hints": "Подсказки",
  "practice.theory": "Теория",
  "practice.context": "КОНТЕКСТ",
  "practice.requirement": "Что нужно сделать",
  "practice.columns": "Столбцы результата",
  "practice.askHint": "Нужна небольшая подсказка?",
  "practice.hintsHeading": "Немного направления",
  "practice.hint": "ПОДСКАЗКА",
  "practice.nextHint": "Следующая подсказка",
  "practice.firstHint": "Открыть первую подсказку",
  "practice.showAnalysis": "Посмотреть разбор решения",
  "practice.theoryHeading": "Коротко о главном",
  "practice.exampleHeading": "Пример на других данных",
  "practice.fullReference": "Полный справочник",
  "practice.openDatabase": "Открыть базу",
  "practice.queryArea": "Редактор и результаты",
  "practice.downloadSql": "Скачать SQL-запрос",
  "practice.copySql": "Скопировать запрос",
  "practice.restoreSql": "Восстановить начальный запрос",
  "practice.stop": "Остановить",
  "practice.run": "Запустить",
  "practice.check": "Проверить решение",
  "practice.retry": "Повторить",
  "practice.results": "Результаты запроса",
  "practice.resultTab": "Результат",
  "practice.checkTab": "Проверка",
  "practice.historyTab": "История",
  "practice.downloadResult": "Скачать результат CSV",
  "practice.downloadCsv": "Скачать CSV",
  "practice.queryError": "Запрос требует внимания",
  "practice.showTheory": "Посмотреть теорию",
  "practice.emptyResult": "Данные ждут твоего запроса",
  "practice.checkPassed": "Отлично, решение работает!",
  "practice.checkFailed": "Почти. Проверим детали.",
  "practice.nextTaskAction": "Следующая задача",
  "practice.emptyCheck": "Проверь, что решение универсально",
  "practice.historyRun": "Запуск",
  "practice.emptyHistory": "Здесь будет история попыток",
  "practice.restartTitle": "Пройти эту задачу заново?",
  "practice.downloadQuery": "Скачать запрос",
  "practice.restartAction": "Начать заново",
  "practice.replaceWithSolution": "Заменить черновик решением?",
  "practice.restoreTitle": "Восстановить начальный запрос?",
  "practice.solutionTitle": "Разбор решения",
  "practice.solutionConfirm": "Открыть готовое решение?",
  "practice.useSolution": "Перенести в редактор",
  "practice.tryAlone": "Попробую сам",
  "practice.showSolution": "Показать решение",
  "practice.checkBase": "Учебная база",
  "practice.checkVariant": "Другие данные",
  "practice.checkEdge": "Граничные случаи",

  "database.eyebrow": "ДАННЫЕ ДЛЯ ПРАКТИКИ",
  "database.heading": "Познакомься с магазином.",
  "database.shop": "Учебный интернет-магазин",
  "database.tableCount": "таблиц",
  "database.rowCount": "строк данных",
  "database.dataTab": "Данные и столбцы",
  "database.schemaTab": "Связи таблиц",
  "database.toTask": "К заданию",
  "database.search": "Поиск по таблице",
  "database.viewData": "Посмотреть данные",
  "database.relationship": "много → один",

  "profile.eyebrow": "ТВОЙ ПУТЬ В SQL",
  "profile.heading": "Каждый запрос — шаг вперёд.",
  "profile.practice": "К практике",
  "profile.repeat": "Повторить задания",
  "profile.percent": "курса пройдено",
  "profile.course": "ПРАКТИКУМ ПО SQL",
  "profile.completeHeading": "Все задачи решены. Отличная работа!",
  "profile.startedHeading": "Хорошее начало. Продолжай.",
  "profile.startHeading": "Всё начинается с первого запроса.",
  "profile.solved": "решено задач",
  "profile.independent": "без подсказок",
  "profile.checks": "проверок решений",
  "profile.runs": "запусков запросов",
  "profile.skills": "Навыки по модулям",
  "profile.settings": "Учебный профиль",
  "profile.name": "Как к тебе обращаться",
  "profile.export": "Экспорт прогресса",
  "profile.reading": "Читаем файл…",
  "profile.import": "Импорт прогресса",
  "profile.file": "Файл прогресса",
  "profile.resetSql": "Сбросить SQL-прогресс",
  "profile.undo": "Вернуть прогресс до последней замены",
  "profile.undoTitle": "Отменить последнюю замену?",
  "profile.restore": "Вернуть прогресс",
  "profile.resetTitle": "Начать практикум заново?",
  "profile.downloadCopy": "Скачать копию",
  "profile.reset": "Сбросить прогресс",
  "profile.importTitle": "Загрузить прогресс из файла?",
  "profile.nextTask": "Следующий шаг",

  "history.eyebrow": "ТВОИ ПОПЫТКИ",
  "history.heading": "У каждого решения есть история.",
  "history.searchPlaceholder": "Поиск по запросу или заданию",
  "history.search": "Поиск в истории",
  "history.checkPassed": "Решение верное",
  "history.checkFailed": "Проверка не пройдена",
  "history.queryError": "Ошибка запроса",
  "history.restore": "Вернуть в редактор",
  "history.noMatches": "Попытки не найдены",
  "history.empty": "Первый запрос ещё впереди",
  "history.openPractice": "Открыть практикум",
  "history.action": "Действие",
  "history.allAttempts": "Все попытки",
  "history.allResults": "Все результаты",
  "history.run": "Запуск SQL",
  "history.check": "Проверка решения",
  "history.success": "Успешные",
  "history.failure": "Неудачные",
  "history.searchChip": "Поиск:",
  "history.total": "Найдено записей:",
  "history.removeFilter": "Снять фильтр:",

  "notes.eyebrow": "ЛИЧНЫЙ КОНСПЕКТ",
  "notes.heading": "Запиши то, что пригодится.",
  "notes.download": "Скачать заметки",
  "notes.editor": "Мой SQL-конспект",
  "notes.temporary": "Только в этой вкладке",
  "notes.autoSave": "Сохраняется автоматически",
  "notes.input": "Заметки по SQL",
  "notes.placeholder": "Например:\n\nWHERE фильтрует строки, а HAVING — группы.\n\nЧтобы найти строки без пары, использую LEFT JOIN и IS NULL.\n\nМой полезный запрос:\n",

  "quiz.question": "Вопрос",
  "quiz.choose": "Выбери ответ на вопрос",
  "quiz.yourAnswer": "Твой ответ",
  "quiz.correct": "Верно!",
  "quiz.wrong": "Неверно.",
  "quiz.correctAnswer": "Правильный ответ:",
  "quiz.retry": "Новая попытка",
  "quiz.next": "Следующий вопрос",
  "quiz.open": "Закрепить тему",
  "quiz.entryReady": "Задание решено. Закрепите тему в коротком тесте.",
  "quiz.entryLocked": "Тест откроется после успешной проверки решения.",
  "quiz.backToTask": "Вернуться к заданию",
  "quiz.heading": "Тест по SQL",
  "quiz.toTask": "Перейти к заданию",
  "quiz.training": "Тренировка ошибок",
  "quiz.chat": "Тест в чате",
  "quiz.lastResult": "Последний результат:",
  "quiz.dialog": "Диалог теста",
  "quiz.trainingFinished": "Тренировка завершена",
  "quiz.finished": "Тест завершён",
  "quiz.review": "Разбор ошибок",
  "quiz.selectedAnswer": "Выбранный ответ:",
  "quiz.explanation": "Объяснение:",
  "quiz.backToResult": "Вернуться к результату полной попытки",
  "quiz.repeatMistakes": "Повторить ошибочные вопросы",
  "quiz.score": "Итоговый балл:",
  "quiz.trainingScore": "Исправлено ошибок:",
  "quiz.noMistakes": "Все ответы верны",

  "account.heading": "Аккаунт практикума",
  "account.signOut": "Выйти",
  "account.mode": "Действие с аккаунтом",
  "account.signInTab": "Вход",
  "account.registerTab": "Регистрация студента",
  "account.signInHeading": "Войти в аккаунт",
  "account.name": "Имя",
  "account.login": "Логин",
  "account.email": "Электронная почта",
  "account.password": "Пароль",
  "account.retryStorage": "Проверить хранилище снова",
  "account.wait": "Подождите…",
  "account.register": "Зарегистрироваться",
  "account.signIn": "Войти",
  "account.guestPractice": "Продолжить как гость",
  "account.guestReturn": "Вернуться к заданию как гость",
  "account.entry": "Вход и регистрация",

  "admin.restrictedEyebrow": "АККАУНТЫ",
  "admin.heading": "Панель администратора",
  "admin.menu": "Разделы админки",
  "admin.newTab": "(в новой вкладке)",
  "admin.backToPractice": "В практикум",
  "admin.overview": "Обзор",
  "admin.overviewIntro": "Состояние аккаунтов и быстрый переход к управлению практикумом.",
  "admin.studentsIntro": "Смотрите прогресс студентов и управляйте доступом к аккаунтам.",
  "admin.quizzes": "Тесты",
  "admin.quizzesIntro": "Редактируйте вопросы и проверяйте, как их увидит студент.",
  "admin.siteTexts": "Тексты сайта",
  "admin.trainingDatabase": "Учебная база",
  "admin.trainingDatabaseIntro": "Меняйте таблицы, столбцы и содержимое базы для SQL-заданий.",
  "admin.siteTextsIntro": "Меняйте названия разделов, заданий и подписи в интерфейсе.",
  "admin.reference": "Справочник SQL",
  "admin.referenceIntro": "Редактируйте заголовки, теги, объяснения и SQL-примеры карточек справочника.",
  "admin.loadingStudents": "Загружаем список студентов…",
  "admin.studentsLoadError": "Не удалось обновить список студентов.",
  "admin.retryStudents": "Загрузить снова",
  "admin.allAccess": "Любой статус",
  "admin.toAccount": "К аккаунту",
  "admin.eyebrow": "УПРАВЛЕНИЕ ПРАКТИКУМОМ",
  "admin.myAccount": "Мой аккаунт",
  "admin.totalStudents": "Всего студентов",
  "admin.accessOpen": "Вход открыт",
  "admin.accessSuspended": "Вход приостановлен",
  "admin.students": "Студенты",
  "admin.search": "Поиск студентов",
  "admin.searchPlaceholder": "Имя или логин",
  "admin.studentList": "Список студентов",
  "admin.independent": "Без подсказок",
  "admin.access": "Доступ",
  "admin.action": "Действие",
  "admin.suspended": "Приостановлен",
  "admin.open": "Открыт",
  "admin.restoreAccess": "Восстановить вход",
  "admin.suspendAccess": "Приостановить вход",
  "admin.restoreAccessTitle": "Восстановить вход?",
  "admin.suspendAccessTitle": "Приостановить вход?",
  "admin.restore": "Восстановить",
  "admin.suspend": "Приостановить",
  "admin.quizHeading": "Вопросы тестов",
  "admin.hidePreview": "Скрыть предпросмотр",
  "admin.preview": "Предпросмотр",
  "admin.questionCount": "Вопросов:",
  "admin.questionText": "Текст вопроса",
  "admin.answerOptions": "Варианты ответа",
  "admin.correct": "Правильный",
  "admin.option": "Вариант",
  "admin.addOption": "Добавить вариант",
  "admin.explanation": "Объяснение (необязательно)",
  "admin.deleteQuestion": "Удалить вопрос",
  "admin.addQuestion": "Добавить вопрос",
  "admin.saveQuiz": "Сохранить вопросы",
  "admin.namesHeading": "Названия на сайте",
  "admin.namesSearch": "Поиск названий",
  "admin.resetName": "Вернуть исходное",
  "admin.saveNames": "Сохранить",
  "admin.nameSaved": "Сохранённое значение",
  "admin.namesNotFound": "Названия не найдены",
  "admin.namesLoading": "Загружаем названия…",
  "admin.namesLoadError": "Не удалось загрузить названия сайта.",
  "admin.namesRetry": "Повторить загрузку",
  "admin.nameEmpty": "Введите название",
  "admin.draftBadge": "не сохранено",
  "admin.studentProgress": "Прогресс студента",
  "admin.studentProgressSolved": "Решено всего:",
  "admin.studentProgressIndependent": "Решено самостоятельно:",

  "about.heading": "Знание начинается с работающего запроса.",
  "about.start": "Перейти к практике",
  "about.database": "Настоящая база",
  "about.check": "Проверка по результату",
  "about.pace": "В своём темпе",
  "about.overview": "КАК УСТРОЕН ПРАКТИКУМ",
  "about.overviewHeading": "Пять модулей. Одна цель — самостоятельность.",
  "about.team": "КОМАНДА",
  "about.teamHeading": "Три участника. Общая работа.",
  "about.frontend": "Фронтенд",
  "about.development": "Разработка",
  "about.design": "UI/UX-дизайн",
  "about.github": "GitHub",
  "about.source": "Исходный код",

  "notFound.eyebrow": "Ошибка 404",
  "notFound.heading": "Страница не найдена",
  "notFound.practice": "К практикуму",
} as const;

export const difficultyNames = {
  Начальный: "common.easy",
  Средний: "common.medium",
  Продвинутый: "common.advanced",
} as const;

export const checkNames: readonly NameKey[] = [
  "practice.checkBase",
  "practice.checkVariant",
  "practice.checkEdge",
];

export function brandName(value: string) {
  return value === staticNames["site.name"] ? "CodeProof" : value;
}

const staticGroups = {
  site: "Название сайта",
  nav: "Шапка и меню",
  common: "Общие элементы",
  catalog: "Каталог заданий",
  practice: "Страница задания",
  database: "Обзор базы",
  reference: "Справочник",
  profile: "Прогресс",
  history: "История запросов",
  notes: "Заметки",
  quiz: "Страница теста",
  account: "Аккаунт",
  admin: "Админка",
  about: "О проекте",
  notFound: "Страница 404",
};

export const MAX_NAME_LENGTH = 2000;
export const referenceCardFields = ["title", "tags", "theory", "example"] as const;
export type ReferenceCardField = typeof referenceCardFields[number];

const referencePageLabels = {
  "reference.eyebrow": "Надзаголовок страницы",
  "reference.heading": "Заголовок страницы",
  "reference.description": "Описание страницы",
  "reference.search": "Название поля поиска",
  "reference.searchPlaceholder": "Подсказка в поле поиска",
  "reference.dialect": "Подпись диалекта SQL",
  "reference.order": "Заголовок блока порядка записи",
  "reference.orderSteps": "Шаги записи запроса",
  "reference.orderExplanation": "Пояснение к порядку записи",
  "reference.tryTask": "Подпись ссылки на задание",
  "reference.empty": "Заголовок пустого результата поиска",
};
type ReferencePageKey = keyof typeof referencePageLabels;

export type NameKey =
  | keyof typeof staticNames
  | ReferencePageKey
  | `module.${number}`
  | `module.short.${number}`
  | `module.subtitle.${number}`
  | `module.description.${number}`
  | `task.${string}`
  | `reference.card.${string}.${ReferenceCardField}`
  | `quiz.title.${string}`
  | `table.${string}`;

export function referenceCardKey(taskId: string, field: ReferenceCardField): NameKey {
  return `reference.card.${taskId}.${field}`;
}

export type NameValues = Partial<Record<NameKey, string>>;
export type NameChanges = Partial<Record<NameKey, string | null>>;

type NameField = { key: NameKey; original: string };
type NameGroup = { id: string; title: string; fields: NameField[] };

const shortModuleNames = ["Основы", "Сортировка", "Связи", "Отчёты", "Аналитика"];

export const nameGroups: NameGroup[] = [
  ...Object.entries(staticGroups).map(([id, title]) => ({
    id,
    title,
    fields: id === "reference"
      ? Object.entries(referencePageLabels).map(([key, original]) => ({ key: key as ReferencePageKey, original }))
      : Object.entries(staticNames)
        .filter(([key]) => key.startsWith(id + "."))
        .map(([key, original]) => ({ key: key as NameKey, original })),
  })),
  {
    id: "modules",
    title: "Учебные модули",
    fields: modules.map((module) => ({ key: `module.${module.id}`, original: module.title })),
  },
  {
    id: "module-filters",
    title: "Короткие названия модулей в каталоге",
    fields: modules.map((module) => ({
      key: `module.short.${module.id}`,
      original: shortModuleNames[module.id - 1] ?? module.title,
    })),
  },
  {
    id: "tasks",
    title: "SQL-задания",
    fields: tasks.map((task) => ({ key: `task.${task.id}`, original: task.title })),
  },
  {
    id: "quizzes",
    title: "Названия тестов",
    fields: tasks.map((task) => ({ key: `quiz.title.${task.id}`, original: task.title })),
  },
  {
    id: "tables",
    title: "Таблицы в обзоре базы",
    fields: tables.map((table) => ({ key: `table.${table.name}`, original: table.label })),
  },
];

const allNameFields: NameField[] = [
  ...nameGroups.filter(({ id }) => id !== "reference").flatMap(({ fields }) => fields),
  ...catalogModuleFields,
  ...lessonContentGroups.flatMap(({ fields }) => fields),
];
export const nameDefaults = new Map(allNameFields.map(({ key, original }) => [key, original]));
export const cloudNameKeys = new Set<NameKey>([
  ...nameDefaults.keys(),
  ...Object.keys(referencePageLabels) as ReferencePageKey[],
  ...tasks.flatMap(({ id }) => referenceCardFields.map((field) => referenceCardKey(id, field))),
]);

export function resolveName(key: NameKey, values: NameValues, defaults?: NameValues) {
  const original = defaults?.[key] ?? nameDefaults.get(key) ?? "";
  if (values[key] !== undefined) return values[key];
  if (key.startsWith("reference.card.") && key.endsWith(".title")) {
    const taskId = key.slice("reference.card.".length, -".title".length);
    return values[`task.${taskId}`] ?? original;
  }
  if (key.startsWith("quiz.title.")) return values[`task.${key.slice("quiz.title.".length)}`] ?? original;
  if (key.startsWith("module.short.")) {
    return values[`module.${Number(key.slice("module.short.".length))}`] ?? original;
  }
  return original;
}

export function mergeNameChanges(values: NameValues, changes: NameChanges): NameValues {
  const next = { ...values };
  for (const [key, value] of Object.entries(changes) as [NameKey, string | null][]) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}
