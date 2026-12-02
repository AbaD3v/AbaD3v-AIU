import { getSupabase } from "../supabase/client";
import type { QuizQuestion } from "./quiz";
import { trainingTables, type TrainingDatabase } from "./training-database";

export const generationDifficulties = [
  { value: "easy", label: "Лёгкая" },
  { value: "medium", label: "Средняя" },
  { value: "hard", label: "Сложная" },
] as const;

export type GenerationDifficulty = typeof generationDifficulties[number]["value"];

export type ExerciseGenerationContext = {
  schema: string;
  topic: string;
  difficulty: GenerationDifficulty;
};

export type QuizGenerationContext = ExerciseGenerationContext & {
  taskId: string;
  taskText: string;
  count: number;
};

export type GeneratedQuizQuestion = Omit<QuizQuestion, "id">;

export type GeneratedExercise = {
  statement: string;
  hints: string[];
  solutionSql: string;
  explanation: string;
};

export function getAdminGenerationSchema(config: TrainingDatabase) {
  return trainingTables(config).map(({ name, fields }) => {
    const columns = fields.map((field) => {
      const type = `${field.name} ${field.type}`;
      if (field.key === "pk") return `${type} PRIMARY KEY`;
      if (field.reference) return `${type} → ${field.reference}`;
      return type;
    });
    return `${name} (${columns.join(", ")})`;
  }).join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

async function invokeGeneration(
  mode: "generate-quiz" | "generate-exercise",
  context: QuizGenerationContext | ExerciseGenerationContext,
  signal?: AbortSignal,
) {
  const { data, error, response } = await getSupabase().functions.invoke<unknown>("sql-assistant", {
    body: { mode, context },
    ...(signal ? { signal } : {}),
  });
  if (error) {
    if (response?.status === 401) throw new Error("Сессия истекла. Войдите снова, чтобы продолжить генерацию.");
    if (response?.status === 403) throw new Error("Для генерации нужен доступ администратора.");
    if (response?.status === 429) throw new Error("Лимит запросов исчерпан. Попробуйте позже.");
    if (response?.status === 400 || response?.status === 413) {
      throw new Error("Сервис отклонил запрос. Проверьте поля генерации.");
    }
    throw new Error("Не удалось выполнить генерацию. Повторите попытку.");
  }
  if (!isRecord(data) || !isRecord(data.data)) {
    throw new Error("Сервис генерации вернул некорректный ответ. Повторите попытку.");
  }
  return data.data;
}

const invalidQuiz = "Сервис вернул некорректные вопросы. Повторите попытку.";

function parseQuestion(input: unknown): GeneratedQuizQuestion {
  if (!isRecord(input)) throw new Error(invalidQuiz);
  const { prompt, options, correctIndex, explanation } = input;
  if (typeof prompt !== "string" || !isStringArray(options) || options.length < 2 ||
      typeof correctIndex !== "number" || !Number.isInteger(correctIndex) ||
      correctIndex < 0 || correctIndex >= options.length || typeof explanation !== "string") {
    throw new Error(invalidQuiz);
  }
  return { prompt, options, correctIndex, explanation };
}

export async function generateQuiz(context: QuizGenerationContext, signal?: AbortSignal) {
  const { questions } = await invokeGeneration("generate-quiz", context, signal);
  if (!Array.isArray(questions) || !questions.length || questions.length > context.count) {
    throw new Error(invalidQuiz);
  }
  return questions.map(parseQuestion);
}

export async function generateExercise(
  context: ExerciseGenerationContext,
  signal?: AbortSignal,
): Promise<GeneratedExercise> {
  const { statement, hints, solutionSql, explanation } = await invokeGeneration("generate-exercise", context, signal);
  if (typeof statement !== "string" || !statement.trim() || !isStringArray(hints) ||
      typeof solutionSql !== "string" || !solutionSql.trim() || typeof explanation !== "string") {
    throw new Error("Сервис вернул некорректное упражнение. Повторите попытку.");
  }
  return { statement, hints, solutionSql, explanation };
}
