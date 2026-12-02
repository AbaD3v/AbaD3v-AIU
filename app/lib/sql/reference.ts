import { tasks } from "./course";
import { renameText, trainingSql, type TrainingDatabase } from "./training-database";
import { referenceCardKey, resolveName, type NameValues } from "../site-names/registry";

export function resolveReferenceCard(taskId: string, values: NameValues, config: TrainingDatabase, defaults: NameValues) {
  const title = referenceCardKey(taskId, "title");
  const tags = referenceCardKey(taskId, "tags");
  const theory = referenceCardKey(taskId, "theory");
  const example = referenceCardKey(taskId, "example");
  const publishedTags = values[tags] ?? defaults[tags];
  const publishedTheory = values[theory] ?? defaults[theory];
  const publishedExample = values[example] ?? defaults[example];
  if ((values[title] ?? defaults[title]) === undefined || publishedTags === undefined ||
      publishedTheory === undefined || publishedExample === undefined) return;

  return {
    title: resolveName(title, values, defaults),
    tags: publishedTags,
    theory: values[theory] ?? renameText(publishedTheory, config),
    example: values[example] ?? trainingSql(publishedExample, config),
  };
}

export function resolveReferenceCards(values: NameValues, config: TrainingDatabase, defaults: NameValues) {
  return tasks.flatMap((task, index) => {
    const card = resolveReferenceCard(task.id, values, config, defaults);
    return card ? [{ task, number: index + 1, card }] : [];
  });
}
