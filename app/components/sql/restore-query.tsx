"use client";
import { useSiteNames } from "@/app/lib/site-names/store";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { lessonFieldKey } from "@/app/lib/site-names/practice-lesson";
import { taskHref } from "@/app/lib/sql/course";
import { useStudy, saveDraft } from "@/app/lib/sql/store";
import { Modal, downloadText } from "./ui";

export default function RestoreQuery({
  taskId,
  sql,
  navigate = false,
  confirmSavedDraft = false,
  children,
  className = "text-button",
}: {
  taskId: string;
  sql: string;
  navigate?: boolean;
  confirmSavedDraft?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const name = useSiteNames();
  const state = useStudy();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  const starter = name(lessonFieldKey(taskId, "starter"));
  const savedDraft = state.drafts[taskId];
  const draft = savedDraft ?? starter;
  function restore() {
    saveDraft(taskId, sql);
    setConfirm(false);
    if (navigate) router.push(taskHref(taskId));
  }
  return (
    <>
      <button
        className={className}
        onClick={() => {
          const hasDraftToReplace = confirmSavedDraft
            ? savedDraft !== undefined
            : draft.trim() !== "" && draft !== starter;
          if (hasDraftToReplace && draft !== sql) {
            setNotice("");
            setConfirm(true);
          } else restore();
        }}
      >
        {children ?? name("common.toEditor")}
        <ArrowUpRight size={14} />
      </button>
      {confirm && (
        <Modal
          title={name("common.replaceDraft")}
          onClose={() => setConfirm(false)}
        >
          <p>
            {name("practice.restoreWarning").replace("{task}", () => name(`task.${taskId}`))}
          </p>
          <pre className="code-snippet solution-code">{draft}</pre>
          {notice && <p role="status">{notice}</p>}
          <div className="modal-actions">
            <button
              className="button button-secondary"
              onClick={() => setConfirm(false)}
            >
              {name("common.cancel")}
            </button>
            <button
              className="button button-secondary"
              onClick={() => {
                try {
                  downloadText(taskId + "-draft.sql", draft);
                  setNotice(name("practice.draftDownloaded"));
                } catch {
                  setNotice(
                    name("practice.draftDownloadError"),
                  );
                }
              }}
            >
              {name("common.downloadDraft")}
            </button>
            <button className="button button-primary" onClick={restore}>
              {name("common.replaceQuery")}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
