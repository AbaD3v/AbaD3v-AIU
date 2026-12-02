import type { Task } from "./course";
import { trainingTask, type TrainingDatabase } from "./training-database";
import { referenceCardKey, resolveName, type NameValues } from "../site-names/registry";

/** Adapt shipped examples to the training database; explicit card edits take precedence. */
export function resolveReferenceCard(task: Task, values: NameValues, config: TrainingDatabase, defaults?: NameValues) {
  const original = trainingTask({
    ...task,
    theory: defaults?.[referenceCardKey(task.id, "theory")] ?? task.theory,
    example: defaults?.[referenceCardKey(task.id, "example")] ?? task.example,
  }, config);
  const tags = referenceCardKey(task.id, "tags");
  return {
    title: resolveName(referenceCardKey(task.id, "title"), values, defaults),
    tags: values[tags] ?? defaults?.[tags] ?? original.tags.join(" / "),
    theory: values[referenceCardKey(task.id, "theory")] ?? original.theory,
    example: values[referenceCardKey(task.id, "example")] ?? original.example,
  };
}
