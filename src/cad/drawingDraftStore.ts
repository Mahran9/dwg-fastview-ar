import { decodeDrawingSnapshot, DrawingSnapshotError, type DrawingDraft } from "./drawingSnapshot";

const DATABASE = "cad-studio-native-drawings";
const STORE = "drafts";

type StoredDraft = {
  id: string;
  token: string;
  current: string;
  previous?: string;
};

export type RecoveredDraft = {
  draft: DrawingDraft;
  token: string;
  fromBackup: boolean;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: "id" }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Drawing database upgrade blocked"));
  });
}

function decodeRecord(id: string, text: string): DrawingDraft {
  const draft = decodeDrawingSnapshot(text);
  if (draft.document.id !== id) throw new DrawingSnapshotError("invalid");
  return draft;
}

export async function readDrawingDrafts(): Promise<{ drafts: RecoveredDraft[]; unreadable: number }> {
  const db = await openDatabase();
  try {
    const rows = await new Promise<StoredDraft[]>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const drafts: RecoveredDraft[] = [];
    let unreadable = 0;
    for (const { id, token, current, previous } of rows) {
      try {
        drafts.push({ draft: decodeRecord(id, current), token, fromBackup: false });
      } catch (error) {
        if (previous && !(error instanceof DrawingSnapshotError && error.reason === "version")) {
          try {
            drafts.push({ draft: decodeRecord(id, previous), token, fromBackup: true });
            continue;
          } catch { /* the current and previous snapshots could not be read */ }
        }
        unreadable++;
      }
    }
    return { drafts, unreadable };
  } finally {
    db.close();
  }
}

export async function writeDrawingDraft(id: string, snapshot: string, expectedToken: string | null): Promise<string | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      const read = store.get(id);
      let committedToken: string | null = null;
      transaction.oncomplete = () => resolve(committedToken);
      transaction.onabort = () => reject(transaction.error ?? new Error("Drawing save aborted"));
      read.onsuccess = () => {
        const existing = read.result as StoredDraft | undefined;
        if ((existing?.token ?? null) !== expectedToken) return;
        const token = crypto.randomUUID();
        let previous = existing?.current;
        if (existing) {
          try {
            decodeRecord(id, existing.current);
          } catch (error) {
            if (error instanceof DrawingSnapshotError && error.reason === "version") return;
            previous = existing.previous;
          }
        }
        store.put({ id, token, current: snapshot, previous } satisfies StoredDraft);
        committedToken = token;
      };
    });
  } finally {
    db.close();
  }
}
