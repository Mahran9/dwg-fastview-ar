import type { DrawingUnit } from "./engineeringCoordinates";

export type DrawingPoint = Readonly<{ x: number; y: number }>;

export type DrawnElement = Readonly<{
  id?: string;
  type: "line" | "rect" | "circle" | "arc" | "ellipse" | "polyline" | "dimLinear" | "dimAligned" | "dimRadius" | "dimDiameter" | "dimArc" | "mtext" | "leader";
  points: DrawingPoint[];
  color: string;
  text?: string;
}>;

type DrawingEntity = Omit<DrawnElement, "points"> & Readonly<{
  id: string;
  layerId: "0";
  points: readonly DrawingPoint[];
}>;

type DrawingEdit = Readonly<{
  index: number;
  removed: readonly DrawingEntity[];
  inserted: readonly DrawingEntity[];
  units?: Readonly<{ before: DrawingUnit; after: DrawingUnit }>;
}>;

type DrawingChange = DrawingEdit & Readonly<{
  documentId: string;
  baseRevision: number;
  revision: number;
}>;

export type DrawingDocument = Readonly<{
  id: string;
  revision: number;
  units: DrawingUnit;
  layers: readonly [Readonly<{ id: "0"; name: string }>];
  entities: readonly DrawingEntity[];
  lastChange: DrawingChange | null;
  undo: readonly DrawingEdit[];
  redo: readonly DrawingEdit[];
}>;

const HISTORY_LIMIT = 100;

export function createDrawingDocument(id: string): DrawingDocument {
  return {
    id,
    revision: 0,
    units: "unitless",
    layers: [{ id: "0", name: "0" }],
    entities: [],
    lastChange: null,
    undo: [],
    redo: [],
  };
}

// Stage points are relative fractions with Y down. The draft model uses Y up.
function reflectY({ x, y }: DrawingPoint): DrawingPoint {
  return { x, y: y === 0 ? 0 : -y };
}

export function projectDrawing(document: DrawingDocument): DrawnElement[] {
  return document.entities.map(({ layerId: _layerId, ...entity }) => ({
    ...entity,
    points: entity.points.map(reflectY),
  }));
}

function validEntity(entity: DrawingEntity): boolean {
  if (!entity.id || entity.layerId !== "0" || !entity.points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) return false;
  if (entity.type !== "line") return true;
  const [start, end] = entity.points;
  return entity.points.length === 2 && (start.x !== end.x || start.y !== end.y);
}

function applyEdit(document: DrawingDocument, edit: DrawingEdit): DrawingDocument {
  const revision = document.revision + 1;
  const entities = document.entities.slice(0, edit.index).concat(edit.inserted, document.entities.slice(edit.index + edit.removed.length));
  return {
    ...document,
    revision,
    units: edit.units?.after ?? document.units,
    entities,
    lastChange: { ...edit, documentId: document.id, baseRevision: document.revision, revision },
  };
}

function commit(document: DrawingDocument, baseRevision: number, edit: DrawingEdit): DrawingDocument {
  if (baseRevision !== document.revision || (!edit.removed.length && !edit.inserted.length && !edit.units)) return document;
  const replacedIds = new Set(edit.removed.map(({ id }) => id));
  const insertedIds = new Set(edit.inserted.map(({ id }) => id));
  if (insertedIds.size !== edit.inserted.length || !edit.inserted.every(validEntity)) return document;
  if (edit.inserted.length && document.entities.some(({ id }) => insertedIds.has(id) && !replacedIds.has(id))) return document;
  return {
    ...applyEdit(document, edit),
    undo: [...document.undo.slice(1 - HISTORY_LIMIT), edit],
    redo: [],
  };
}

export function createDrawingLine(id: string, start: DrawingPoint, end: DrawingPoint): DrawingEntity | null {
  const entity: DrawingEntity = {
    id,
    layerId: "0",
    type: "line",
    points: [reflectY(start), reflectY(end)],
    color: "#0d9488",
  };
  return validEntity(entity) ? entity : null;
}

export function appendDrawingLine(document: DrawingDocument, baseRevision: number, line: DrawingEntity): DrawingDocument {
  if (line.type !== "line") return document;
  return commit(document, baseRevision, { index: document.entities.length, removed: [], inserted: [line] });
}

export function setDrawingUnits(document: DrawingDocument, units: DrawingUnit): DrawingDocument {
  if (document.units === units) return document;
  return commit(document, document.revision, { index: 0, removed: [], inserted: [], units: { before: document.units, after: units } });
}

// Compatibility adapter for existing drafting tools while their typed commands are migrated.
export function updateDrawingFromStage(
  document: DrawingDocument,
  transactionId: string,
  update: (previous: DrawnElement[]) => DrawnElement[],
): DrawingDocument {
  const previous = projectDrawing(document);
  const next = update(previous);
  let index = 0;
  while (index < Math.min(previous.length, next.length) && previous[index] === next[index]) index++;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (previousEnd > index && nextEnd > index && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd--;
    nextEnd--;
  }
  const inserted = next.slice(index, nextEnd).map((element, offset): DrawingEntity => ({
    ...element,
    id: element.id ?? `${transactionId}:${offset}`,
    layerId: "0",
    points: element.points.map(reflectY),
  }));
  return commit(document, document.revision, { index, removed: document.entities.slice(index, previousEnd), inserted });
}

export function undoDrawing(document: DrawingDocument): DrawingDocument {
  const edit = document.undo.at(-1);
  if (!edit) return document;
  return {
    ...applyEdit(document, { index: edit.index, removed: edit.inserted, inserted: edit.removed,
      units: edit.units ? { before: edit.units.after, after: edit.units.before } : undefined }),
    undo: document.undo.slice(0, -1),
    redo: [...document.redo, edit],
  };
}

export function redoDrawing(document: DrawingDocument): DrawingDocument {
  const edit = document.redo.at(-1);
  if (!edit) return document;
  return {
    ...applyEdit(document, edit),
    undo: [...document.undo, edit],
    redo: document.redo.slice(0, -1),
  };
}
