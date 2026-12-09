import { useEffect, useRef, useState } from "react";
import { readDrawingDrafts, writeDrawingDraft } from "./drawingDraftStore";
import { encodeDrawingSnapshot, type DrawingDraft } from "./drawingSnapshot";

export type DraftSaveStatus = "pending" | "saved" | "error" | "conflict";

export const DRAFT_SAVE_LABELS: Record<DraftSaveStatus, string> = {
  pending: "جارٍ حفظ المسودة…",
  saved: "محفوظ على هذا المتصفح",
  error: "تعذر حفظ المسودة محلياً",
  conflict: "حُفظت نسخة أخرى في تبويب مختلف",
};

type DraftWrite = {
  token: string | null;
  saved?: DrawingDraft;
  failed?: DrawingDraft;
  writing: boolean;
  conflict: boolean;
};

function sameDraft(a: DrawingDraft | undefined, b: DrawingDraft): boolean {
  return !!a && a.document === b.document && a.sheet.createdAt === b.sheet.createdAt
    && a.sheet.measurementPins === b.sheet.measurementPins
    && a.sheet.markups === b.sheet.markups && a.sheet.calibration === b.sheet.calibration;
}

export function useDrawingDraftStorage(drafts: readonly DrawingDraft[], restore: (drafts: DrawingDraft[]) => void) {
  const records = useRef(new Map<string, DraftWrite>());
  const load = useRef<ReturnType<typeof readDrawingDrafts> | null>(null);
  const restored = useRef<Promise<void>>(Promise.resolve());
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState({ recovered: 0, unreadable: 0, unavailable: false });
  const [result, setResult] = useState(0);

  useEffect(() => {
    let active = true;
    const reading = load.current ??= readDrawingDrafts();
    restored.current = reading.then(({ drafts: saved, unreadable }) => {
      if (!active) return;
      for (const { draft, token, fromBackup } of saved) {
        records.current.set(draft.document.id, { token, saved: fromBackup ? undefined : draft, writing: false, conflict: false });
      }
      restore(saved.map(({ draft }) => draft));
      setNotice({ recovered: saved.filter(({ fromBackup }) => fromBackup).length, unreadable, unavailable: false });
    }).catch(() => {
      if (active) setNotice({ recovered: 0, unreadable: 0, unavailable: true });
    }).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, [restore]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      for (const draft of drafts) {
        const { id } = draft.document;
        const record = records.current.get(id) ?? { token: null, writing: false, conflict: false };
        if (record.writing || record.conflict || sameDraft(record.saved, draft) || sameDraft(record.failed, draft)) continue;
        records.current.set(id, record);
        record.writing = true;
        void Promise.resolve().then(() => writeDrawingDraft(id, encodeDrawingSnapshot(draft), record.token))
          .then((token) => {
            if (token === null) {
              record.conflict = true;
              return;
            }
            record.token = token;
            record.saved = draft;
            record.failed = undefined;
          }).catch(() => {
            record.failed = draft;
          }).finally(() => {
            record.writing = false;
            setResult((version) => version + 1);
          });
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [drafts, ready, result]);

  const statuses: Record<string, DraftSaveStatus> = {};
  for (const draft of drafts) {
    const record = records.current.get(draft.document.id);
    statuses[draft.document.id] = record?.conflict ? "conflict"
      : sameDraft(record?.saved, draft) ? "saved"
        : sameDraft(record?.failed, draft) ? "error" : "pending";
  }

  const retry = (id: string) => {
    const record = records.current.get(id);
    if (!record?.failed) return;
    record.failed = undefined;
    setResult((version) => version + 1);
  };
  return { statuses, notice, retry, waitForRestore: () => restored.current };
}
