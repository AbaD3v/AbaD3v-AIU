import { useSiteNames } from "@/app/lib/site-names/store";
import type { QuizQuestion } from "@/app/lib/sql/quiz";
import { Plus, Trash2 } from "lucide-react";
import type { Ref } from "react";
import styles from "./quiz-editor.module.css";

type QuestionFields = Omit<QuizQuestion, "id">;

export default function QuizQuestionFields({ question, radioGroup, onChange, promptInput }: {
  question: QuestionFields;
  radioGroup: string;
  onChange: (patch: Partial<QuestionFields>) => void;
  promptInput?: Ref<HTMLTextAreaElement>;
}) {
  const name = useSiteNames();
  const optionsTitle = `${radioGroup}-options`;

  function removeOption(index: number) {
    let { correctIndex } = question;
    if (index === correctIndex) correctIndex = -1;
    else if (index < correctIndex) correctIndex--;
    onChange({ options: question.options.filter((_, optionIndex) => optionIndex !== index), correctIndex });
  }

  return (
    <>
      <label className={styles.field}>
        {name("admin.questionText")}
        <textarea ref={promptInput} rows={2} value={question.prompt}
          onChange={(event) => onChange({ prompt: event.target.value })} />
      </label>
      <fieldset className={styles.options} aria-labelledby={optionsTitle}>
        <span id={optionsTitle} className={styles.optionsTitle}>{name("admin.answerOptions")}</span>
        <p>Введите минимум два разных ответа и отметьте правильный.</p>
        {question.options.map((option, index) => {
          const optionLabel = `${name("admin.option")} ${index + 1}`;
          const correctLabel = `${name("admin.correct")} ${optionLabel.toLocaleLowerCase("ru")}`;
          const deleteLabel = `${name("common.delete")} ${optionLabel.toLocaleLowerCase("ru")}`;
          return (
            <div key={index} className={styles.option}>
              <label className={styles.correct} title={correctLabel}>
                <input type="radio" name={radioGroup} checked={question.correctIndex === index}
                  onChange={() => onChange({ correctIndex: index })} />
                <span className="sr-only">{correctLabel}</span>
              </label>
              <label className={styles.field}>
                <span className="sr-only">{optionLabel}</span>
                <input type="text" placeholder={optionLabel} value={option}
                  onChange={(event) => onChange({ options: question.options.map((text, optionIndex) =>
                    optionIndex === index ? event.target.value : text) })} />
              </label>
              <button type="button" className={styles.iconButton} disabled={question.options.length <= 2}
                aria-label={deleteLabel} title={deleteLabel} onClick={() => removeOption(index)}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </fieldset>
      <div className={styles.fieldActions}>
        <button type="button" className="button button-secondary"
          onClick={() => onChange({ options: [...question.options, ""] })}>
          <Plus size={15} aria-hidden="true" />{name("admin.addOption")}
        </button>
      </div>
      <label className={styles.field}>
        {name("admin.explanation")}
        <textarea rows={2} value={question.explanation}
          onChange={(event) => onChange({ explanation: event.target.value })} />
      </label>
    </>
  );
}
