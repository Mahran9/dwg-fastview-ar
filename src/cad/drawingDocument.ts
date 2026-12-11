import {validPresets,type PaperPreset} from "./paperPresets.ts";
import { ENGINEERING_UNITS, engineeringToStage, isDrawingCoordinate, stageToEngineering, type DrawingUnit, type EngineeringUnit } from "./engineeringCoordinates.ts";
import { drawingTransformMatrix, type DrawingTransform } from "./drawingTransform.ts";
import { validOrientedEllipse } from "./ellipseGeometry.ts";
import { editLineAtBoundary, offsetGeometry, type ConnectionEdit, type PrecisionEdit } from "./precisionEdit.ts";
import { breakLine, connectCorner, joinPaths } from "./lineConnections.ts";
import { moveGrip } from "./gripEditing.ts";
import {expandBlock,validBlocks,type BlockDefinition} from "./blocks.ts";
import {transformLines,validHatch,type HatchSpec} from "./solidHatch.ts";
import {validAngular,type AngularSpec} from "./angularDimension.ts";
import {validRadial,type RadialSpec} from "./radialDimension.ts";
import { resolveDimensions, validDimension, type DimensionSpec } from "./linkedDimension.ts";

export type DrawingPoint = Readonly<{ x: number; y: number }>;

export type DrawnElement = Readonly<{
  id?: string;
  layerId?: string;
  hatch?:HatchSpec;
  block?:string;
  type: "hatch" | "insert" | "line" | "rect" | "circle" | "arc" | "ellipse" | "polyline" | "dimLinear" | "dimAligned" | "dimRadius" | "dimAngular" | "dimDiameter" | "dimArc" | "mtext" | "leader";
  points: DrawingPoint[];
  color: string;
  text?: string;
  dimension?: DimensionSpec;
  angular?: AngularSpec;
  radial?: RadialSpec;
  missing?: boolean;
  textStyle?: Readonly<{ height: number; angle: number; align: "left" | "center" | "right";
    paragraph?: Readonly<{width:number; spacing:number}> }>;
  oriented?: true;
}>;

type DrawingEntity = Omit<DrawnElement, "points"> & Readonly<{
  id: string;
  layerId: string;
  points: readonly DrawingPoint[];
}>;

export type DrawingLayer = Readonly<{ id: string; name: string; visible?: boolean }>;
export type DrawingLayers = Readonly<{ layers: readonly DrawingLayer[]; activeLayerId: string }>;

type DrawingEdit = Readonly<{
  index: number;
  removed: readonly DrawingEntity[];
  inserted: readonly DrawingEntity[];
  units?: Readonly<{ before: DrawingUnit; after: DrawingUnit }>;
  presets?: {before:readonly PaperPreset[];after:readonly PaperPreset[]};
  library?: {before:readonly BlockDefinition[];after:readonly BlockDefinition[]};
  layerState?: Readonly<{ before: DrawingLayers; after: DrawingLayers }>;
}>;

type DrawingChange = DrawingEdit & Readonly<{
  documentId: string;
  baseRevision: number;
  revision: number;
}>;

export type DrawingDocument = DrawingLayers & Readonly<{
  presets?:readonly PaperPreset[];
  blocks?:readonly BlockDefinition[];
  id: string;
  revision: number;
  units: DrawingUnit;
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
    activeLayerId: "0",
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
  const entities = resolveDimensions(document.entities);
  return entities.map(({ layerId, ...entity }) => ({
    ...entity,
    ...(layerId === "0" ? {} : { layerId }),
    points: entity.points.map(reflectY),
  }));
}

export function validTextStyle(style: unknown, type: unknown, text: unknown): style is NonNullable<DrawnElement["textStyle"]> {
  if (!style || typeof style !== "object" || type !== "mtext" || typeof text !== "string" ||
      !text.trim() || text.length > 4096 || /[\r\u2028\u2029]/.test(text)) return false;
  const {height, angle, align, paragraph} = style as Record<string, unknown>;
  if (paragraph === undefined) {
    if (text.includes("\n")) return false;
  } else {
    if (!paragraph || typeof paragraph !== "object") return false;
    const {width,spacing} = paragraph as Record<string, unknown>;
    if (!(typeof width === "number" && width >= 0.1 && width <= 100000 &&
      typeof spacing === "number" && spacing >= 1 && spacing <= 5)) return false;
  }
  return typeof height === "number" && height >= 0.1 && height <= 1000 &&
    typeof angle === "number" && Math.abs(angle) <= 360 &&
    (align === "left" || align === "center" || align === "right");
}

function validEntity(entity: DrawingEntity): boolean {
  if(entity.type==="hatch" ? !validHatch(entity.hatch,entity.points) : entity.hatch!==undefined) return false;
  if ((entity.angular!==undefined || entity.type==="dimAngular") && !validAngular(entity.angular,entity.type,entity.points)) return false;
  if (entity.radial!==undefined && !validRadial(entity.radial,entity.type,entity.points)) return false;
  if (entity.dimension!==undefined && !validDimension(entity.dimension,entity.type,entity.points.length)) return false;
  if (entity.textStyle !== undefined && !validTextStyle(entity.textStyle, entity.type, entity.text)) return false;
  if (!entity.id || !entity.points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) return false;
  if (entity.oriented && (entity.type !== "ellipse" || !validOrientedEllipse(entity.points))) return false;
  if (entity.type !== "line") return true;
  const [start, end] = entity.points;
  return entity.points.length === 2 && (start.x !== end.x || start.y !== end.y);
}

function applyEdit(document: DrawingDocument, edit: DrawingEdit): DrawingDocument {
  const revision = document.revision + 1;
  const entities = edit.removed.length || edit.inserted.length
    ? document.entities.slice(0, edit.index).concat(edit.inserted, document.entities.slice(edit.index + edit.removed.length))
    : document.entities;
  return {
    ...document,
    ...edit.layerState?.after,
    ...(edit.presets?{presets:edit.presets.after}:{}),
    ...(edit.library ? {blocks:edit.library.after} : {}),
    revision,
    units: edit.units?.after ?? document.units,
    entities: resolveDimensions(entities),
    lastChange: { ...edit, documentId: document.id, baseRevision: document.revision, revision },
  };
}

function commit(document: DrawingDocument, baseRevision: number, edit: DrawingEdit): DrawingDocument {
  if (baseRevision !== document.revision || (!edit.removed.length && !edit.inserted.length && !edit.units && !edit.layerState && !edit.library && !edit.presets)) return document;
  if(edit.inserted.some(e=>e.type==="insert" || e.block!==undefined)){
    const next=document.entities.slice(0,edit.index).concat(edit.inserted,document.entities.slice(edit.index+edit.removed.length));
    if(!validBlocks(document.blocks??[],next)) return document;
  }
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

export const MAX_DRAWING_ENTITIES=100_000;
export const MAX_DRAWING_POINTS=1_000_000;

export function explodeBlocks(document:DrawingDocument,revision:number,ids:ReadonlySet<string>,transactionId:string){
  if(revision!==document.revision || !ids.size || !document.blocks?.length) return document;
  const defs=new Map(document.blocks.map(def=>[def.name,def]));
  const hidden=new Set(document.layers.filter(l=>l.visible===false).map(l=>l.id));
  const targets=new Map<number,BlockDefinition>();
  let count=document.entities.length,points=0;
  for(const [i,el] of document.entities.entries()){
    if(el.type!=="insert" || !ids.has(el.id) || hidden.has(el.layerId)){
      points+=el.points.length;
      continue;
    }
    const def=defs.get(el.block!);
    if(!def) return document;
    targets.set(i,def);
    count+=def.members.length-1;
    for(const member of def.members) points+=member.points.length;
  }
  if(!targets.size || count>MAX_DRAWING_ENTITIES || points>MAX_DRAWING_POINTS) return document;
  const indices=Array.from(targets.keys());
  const index=indices[0],end=indices.at(-1)!+1;
  const inserted:DrawingEntity[]=[];
  let serial=0;
  for(let i=index;i<end;i++){
    const ref=document.entities[i],def=targets.get(i);
    if(!def){inserted.push(ref);continue;}
    const members=expandBlock(def,{...ref,points:ref.points.map(reflectY)});
    for(const member of members){
      if(!member.points.every(p=>isDrawingCoordinate(stageToEngineering(p,"mm"),"mm"))) return document;
      inserted.push({...member,id:transactionId+":"+serial++,layerId:ref.layerId,points:member.points.map(reflectY)});
    }
  }
  return commit(document,revision,{index,removed:document.entities.slice(index,end),inserted});
}

export function defineBlock(document:DrawingDocument,definition:BlockDefinition){
  const before=document.blocks??[],after=[...before,definition];
  if(!validBlocks(after,document.entities)) return document;
  return commit(document,document.revision,{index:0,removed:[],inserted:[],library:{before,after}});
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
  return commit(document, baseRevision, { index: document.entities.length, removed: [], inserted: [{ ...line, layerId: document.activeLayerId }] });
}

export const MAX_DRAWING_LAYERS = 256;
export const validDrawingLayerName = (name: string) => name.length > 0 && name.length <= 80 && !/[\x00-\x1f<>/\\":;?*|=]/.test(name);

export function editDrawingLayers(document: DrawingDocument, action:
  { type: "add"; id: string; name: string } | { type: "activate" | "toggle"; id: string },
): DrawingDocument {
  const { layers, activeLayerId } = document;
  let after: DrawingLayers;
  if (action.type === "add") {
    const name = action.name.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(action.id) || !validDrawingLayerName(name) || layers.length >= MAX_DRAWING_LAYERS ||
      layers.some((layer) => layer.id === action.id || layer.name.toLowerCase() === name.toLowerCase())) return document;
    after = { layers: [...layers, { id: action.id, name }], activeLayerId: action.id };
  } else {
    const layer = layers.find(({ id }) => id === action.id);
    if (!layer || (action.type === "activate" && (layer.visible === false || layer.id === activeLayerId))) return document;
    if (action.type === "toggle" && layer.id === activeLayerId) return document;
    after = action.type === "activate" ? { layers, activeLayerId: layer.id } : {
      activeLayerId, layers: layers.map((item) => item === layer ? { ...item, visible: layer.visible === false } : item),
    };
  }
  return commit(document, document.revision, { index: 0, removed: [], inserted: [], layerState: { before: { layers, activeLayerId }, after } });
}

export function setDrawingUnits(document: DrawingDocument, units: DrawingUnit): DrawingDocument {
  if (document.units === units) return document;
  return commit(document, document.revision, { index: 0, removed: [], inserted: [], units: { before: document.units, after: units } });
}

export function applyPrecisionEdit(document: DrawingDocument, revision: number, command: PrecisionEdit, id: string): DrawingDocument {
  if (revision !== document.revision) return document;
  const hidden = new Set(document.layers.filter(({ visible }) => visible === false).map(({ id: layerId }) => layerId));
  const unit = document.units === "unitless" ? "mm" : document.units;
  if ("firstId" in command || command.type === "break") return applyConnection(document, command, id, unit, hidden);
  const index = document.entities.findIndex((entity) => entity.id === command.targetId && !hidden.has(entity.layerId));
  if (index < 0) return document;
  const target = document.entities[index];
  const world = (points: readonly DrawingPoint[]) => points.map((point) => stageToEngineering(reflectY(point), unit));
  let result: DrawingPoint[] | null;
  if (command.type === "grip") {
    result = moveGrip(target.type, world(target.points), command.index, stageToEngineering(command.pick, unit));
  } else if (command.type === "offset") {
    if (target.type !== "line" && target.type !== "circle" && target.type !== "arc") return document;
    result = offsetGeometry(target.type, world(target.points), command.distance);
  } else {
    const boundary = document.entities.find((entity) => entity.id === command.boundaryId && !hidden.has(entity.layerId));
    if (!boundary || boundary === target || boundary.type !== "line" || target.type !== "line") return document;
    result = editLineAtBoundary(command.type, world(target.points), world(boundary.points), stageToEngineering(command.pick, unit));
  }
  if (!result?.every((point) => isDrawingCoordinate(point, unit))) return document;
  const points = result.map((point) => reflectY(engineeringToStage(point, unit)));
  if (command.type === "grip" && (points.every(({ x, y }, i) => x === target.points[i]?.x && y === target.points[i]?.y) ||
    points.slice(1).some((point, i) => point.x === points[i].x && point.y === points[i].y))) return document;
  if (points[0].x === points[1].x && points[0].y === points[1].y) return document;
  if (command.type === "offset") {
    if (points.every(({ x, y }, i) => x === target.points[i]?.x && y === target.points[i]?.y)) return document;
    return commit(document, revision, { index: document.entities.length, removed: [], inserted: [{ ...target, id, points }] });
  }
  return commit(document, revision, { index, removed: [target], inserted: [{ ...target, points }] });
}

function applyConnection(document: DrawingDocument, command: ConnectionEdit, id: string, unit: EngineeringUnit, hidden: ReadonlySet<string>): DrawingDocument {
  const find = (entityId: string) => document.entities.findIndex((e) => e.id === entityId && !hidden.has(e.layerId));
  const world = (entity: DrawingEntity) => entity.points.map((p) => stageToEngineering(reflectY(p), unit));
  const pointsOf = (points: readonly DrawingPoint[]) => points.map((p) => reflectY(engineeringToStage(p, unit)));
  const revision = document.revision;
  if (command.type === "break") {
    const index = find(command.targetId);
    const source = document.entities[index];
    if (source?.type !== "line") return document;
    const hit = breakLine(world(source), stageToEngineering(command.pick, unit));
    if (!hit || !isDrawingCoordinate(hit, unit)) return document;
    const [split] = pointsOf([hit]);
    return commit(document, revision, { index, removed: [source], inserted: [
      { ...source, points: [source.points[0], split] }, { ...source, id, points: [split, source.points[1]] },
    ] });
  }
  const i = find(command.firstId), j = find(command.secondId);
  const first = document.entities[i], second = document.entities[j];
  if (!first || !second || i === j || first.layerId !== second.layerId) return document;
  const index = Math.min(i, j);
  const removed = document.entities.slice(index, Math.max(i, j) + 1);
  if (command.type === "join") {
    if (![first.type, second.type].every((type) => type === "line" || type === "polyline")) return document;
    const points = joinPaths(world(first), world(second), 1e-6 / ENGINEERING_UNITS[unit]);
    if (!points?.every((p) => isDrawingCoordinate(p, unit))) return document;
    const joined: DrawingEntity = { ...first, type: "polyline", points: pointsOf(points) };
    const inserted = removed.flatMap((entity, offset) => offset === 0 ? [joined] : entity === first || entity === second ? [] : [entity]);
    return commit(document, revision, { index, removed, inserted });
  }
  if (first.type !== "line" || second.type !== "line") return document;
  const result = connectCorner(command.type, world(first), world(second),
    [stageToEngineering(command.firstPick, unit), stageToEngineering(command.secondPick, unit)], command.size);
  if (!result || ![...result.firstLine, ...result.secondLine, ...result.connector].every((p) => isDrawingCoordinate(p, unit))) return document;
  const inserted = removed.map((entity) => entity === first ? { ...first, points: pointsOf(result.firstLine) }
    : entity === second ? { ...second, points: pointsOf(result.secondLine) } : entity);
  const connector = pointsOf(result.connector);
  if (connector[0].x === connector[1].x && connector[0].y === connector[1].y) return document;
  inserted.push({ ...first, id, type: command.type === "fillet" ? "arc" : "line", points: connector });
  return commit(document, revision, { index, removed, inserted });
}

// Apply one document revision to the entire visible selection.
export function modifyDrawing(
  document: DrawingDocument, baseRevision: number, ids: ReadonlySet<string>, command: DrawingTransform, transactionId: string,
): DrawingDocument {
  if (document.revision !== baseRevision || !ids.size) return document;
  const hidden = new Set(document.layers.filter(({ visible }) => visible === false).map(({ id }) => id));
  const selected = (entity: DrawingEntity) => ids.has(entity.id) && !hidden.has(entity.layerId);
  const first = document.entities.findIndex(selected);
  if (first === -1) return document;
  let last = document.entities.length - 1;
  while (!selected(document.entities[last])) last--;
  const source = document.entities.slice(first, last + 1);
  if (command.type === "erase") {
    return commit(document, baseRevision, { index: first, removed: source, inserted: source.filter((entity) => !selected(entity)) });
  }
  const matrix = drawingTransformMatrix(command);
  if (!matrix) return document;
  const { a, b, c, d, origin, offset } = matrix;
  const unit = document.units === "unitless" ? "mm" : document.units;
  const axial = (Math.abs(b) < 1e-14 && Math.abs(c) < 1e-14) || (Math.abs(a) < 1e-14 && Math.abs(d) < 1e-14);
  const inserted: DrawingEntity[] = [];
  const copyIds=new Map<string,string>();
  const selectedCurves=new Set(source.filter(e=>(e.type==="circle" || e.type==="arc") && selected(e)).map(e=>e.id));
  if (command.type==="copy") for (const item of source) {
    if (selected(item)) copyIds.set(item.id,`${transactionId}:${copyIds.size}`);
  }
  for (const entity of source) {
    if (!selected(entity)) {
      if (command.type !== "copy") inserted.push(entity);
      continue;
    }
    const world = entity.points.map((point) => stageToEngineering(reflectY(point), unit));
    let type = entity.type;
    let original = world;
    if (type === "ellipse" && !entity.oriented) {
      const [p, q, r] = original;
      original = [p, { x: q.x, y: p.y }, { x: p.x, y: r.y }];
    }
    if (type === "rect" && !axial) {
      const [p, q] = original;
      type = "polyline";
      original = [p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }, p];
    }
    const transformed = original.map(({ x, y }) => ({
      x: a * (x - origin.x) + c * (y - origin.y) + offset.x,
      y: b * (x - origin.x) + d * (y - origin.y) + offset.y,
    }));
    if (!transformed.every((point) => isDrawingCoordinate(point, unit))) return document;
    if (type === "arc" && command.type === "mirror") [transformed[1], transformed[2]] = [transformed[2], transformed[1]];
    let textStyle = entity.textStyle;
    if (textStyle && (command.type === "rotate" || command.type === "scale" || command.type === "mirror")) {
      const radians = textStyle.angle * Math.PI / 180;
      const x = Math.cos(radians), y = Math.sin(radians);
      textStyle = { ...textStyle, height: textStyle.height * Math.hypot(a, b),
        ...(textStyle.paragraph ? {paragraph:{...textStyle.paragraph,width:textStyle.paragraph.width*Math.hypot(a,b)}} : {}),
        angle: Math.atan2(b*x + d*y, a*x + c*y) * 180 / Math.PI };
      if (!validTextStyle(textStyle, type, entity.text)) return document;
    }
    let dimension=entity.dimension;
    if (dimension) {
      if (command.type==="copy") {
        dimension={...dimension,refs:dimension.refs.map(ref=>{
          const id=ref && copyIds.get(ref.id);
          return ref && id ? {...ref,id} : null;
        })};
      } else if (command.type==="scale") dimension={...dimension,offset:dimension.offset*command.amount};
      else if (command.type==="mirror" && dimension.axis==="aligned") dimension={...dimension,offset:-dimension.offset};
    }
    let angular=entity.angular;
    if(angular?.refs.length){
      if(command.type==="copy"){
        const refs=angular.refs.map(id=>copyIds.get(id));
        angular={...angular,refs:refs.every(Boolean)?refs as string[]:[]};
      } else if(!angular.refs.every(id=>ids.has(id))){
        for(let i=0;i<world.length-1;i++) transformed[i]=world[i];
      }
    }
    let radial=entity.radial;
    if (radial && command.type==="copy") {
      radial={...radial,source:radial.source ? copyIds.get(radial.source) ?? null : null};
    } else if (radial?.source && !selectedCurves.has(radial.source)) {
      // Move only the callout when the measured curve stays in place.
      transformed[0]=world[0];
      transformed[1]=world[1];
    } else if (radial?.source && command.type==="mirror") {
      radial={...radial,position:1-radial.position};
    }
    let hatch=entity.hatch;
    if(hatch?.lines && command.type!=="copy" && command.type!=="move"){
      const lines=transformLines(hatch.lines,a,b,c,d);
      if(!lines) return document;
      hatch={...hatch,lines};
    }
    inserted.push({
      ...(hatch?{...entity,hatch}:entity), type, id: copyIds.get(entity.id) ?? entity.id,
      ...(angular ? {angular} : {}),
      ...(radial ? {radial,missing:false} : {}),
      ...(dimension ? {dimension,missing:false} : {}),
      ...(textStyle ? {textStyle} : {}),
      ...(type === "ellipse" ? { oriented: true } : {}),
      points: transformed.map((point) => reflectY(engineeringToStage(point, unit))),
    });
  }
  return command.type === "copy"
    ? commit(document, baseRevision, { index: document.entities.length, removed: [], inserted })
    : commit(document, baseRevision, { index: first, removed: source, inserted });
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
  const existingLayers = new Map(document.entities.slice(index, previousEnd).map(({ id, layerId }) => [id, layerId]));
  const inserted = next.slice(index, nextEnd).map((element, offset): DrawingEntity => ({
    ...element,
    id: element.id ?? `${transactionId}:${offset}`,
    layerId: (element.id && existingLayers.get(element.id)) || document.activeLayerId,
    points: element.points.map(reflectY),
  }));
  return commit(document, document.revision, { index, removed: document.entities.slice(index, previousEnd), inserted });
}

export function updatePresets(doc:DrawingDocument,after:readonly PaperPreset[]){
  if(!validPresets(after))return doc;
  return commit(doc,doc.revision,{index:0,removed:[],inserted:[],presets:{before:doc.presets??[],after}});
}

export function undoDrawing(document: DrawingDocument): DrawingDocument {
  const edit = document.undo.at(-1);
  if (!edit) return document;
  return {
    ...applyEdit(document, { index: edit.index, removed: edit.inserted, inserted: edit.removed,
      presets:edit.presets && {before:edit.presets.after,after:edit.presets.before},
      library: edit.library && {before:edit.library.after,after:edit.library.before},
      layerState: edit.layerState && { before: edit.layerState.after, after: edit.layerState.before },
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
