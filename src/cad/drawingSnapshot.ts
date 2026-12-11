import type { BlueprintSheet, MeasurementPin, SheetMarkup } from "../types";
import { isCalibration, isMarkup, isMeasurementPin, isRecord } from "../utils/sheetStateValidation.ts";
import { createDrawingDocument, MAX_DRAWING_ENTITIES, MAX_DRAWING_POINTS, MAX_DRAWING_LAYERS, validDrawingLayerName, validTextStyle, type DrawingDocument, type DrawingLayer } from "./drawingDocument.ts";
import { isEngineeringUnit } from "./engineeringCoordinates.ts";
import { validOrientedEllipse } from "./ellipseGeometry.ts";
import { validDimension } from "./linkedDimension.ts";
import {validBlocks} from "./blocks.ts";
import {validHatch} from "./solidHatch.ts";
import {validAngular} from "./angularDimension.ts";
import { validRadial } from "./radialDimension.ts";

export const DRAWING_EXTENSION = ".cadstudio";
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;
const FORMAT = "cad-studio-drawing";
const MAX_ENTITIES = MAX_DRAWING_ENTITIES;
const MAX_POINTS = MAX_DRAWING_POINTS;
const documentId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;
const entityId = /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,127}$/;
const color = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

const pointCounts = {
  hatch: 2, insert: 3, line: 2, rect: 2, circle: 2, arc: 3, ellipse: 3, polyline: 2,
  dimLinear: 2, dimAligned: 2, dimRadius: 2, dimDiameter: 2, dimAngular: 4, dimArc: 3,
  mtext: 1, leader: 2,
} satisfies Record<DrawingDocument["entities"][number]["type"], number>;

export type DrawingDraft = {
  document: DrawingDocument;
  sheet: Pick<BlueprintSheet, "createdAt" | "measurementPins" | "markups" | "calibration">;
};

export class DrawingSnapshotError extends Error {
  readonly reason: "invalid" | "version" | "size";

  constructor(reason: DrawingSnapshotError["reason"]) {
    super(`Drawing snapshot: ${reason}`);
    this.reason = reason;
  }
}

function invalid(): never {
  throw new DrawingSnapshotError("invalid");
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validPin(value: unknown): value is MeasurementPin {
  return isMeasurementPin(value) && typeof value.type === "string" && color.test(value.color)
    && (value.bulges === undefined || (Array.isArray(value.bulges) && value.bulges.every(finite)))
    && (value.pageNumber === undefined || (Number.isSafeInteger(value.pageNumber) && value.pageNumber >= 1))
    && (value.linkedItemId === undefined || typeof value.linkedItemId === "string")
    && (value.category === undefined || typeof value.category === "string");
}

function validMarkup(value: unknown): value is SheetMarkup {
  return isMarkup(value) && typeof value.kind === "string" && color.test(value.color)
    && (value.text === undefined || typeof value.text === "string")
    && (value.size === undefined || (finite(value.size) && value.size > 0));
}

function validateEntities(value: unknown, layerIds: ReadonlySet<string>, version: number): DrawingDocument["entities"] {
  if (!Array.isArray(value) || value.length > MAX_ENTITIES) invalid();
  const identifiers = new Set<string>();
  let pointsTotal = 0;
  return value.map((entity: unknown): DrawingDocument["entities"][number] => {
    if (!isRecord(entity) || typeof entity.id !== "string" || !entityId.test(entity.id) || identifiers.has(entity.id)
      || typeof entity.layerId !== "string" || !layerIds.has(entity.layerId) || typeof entity.type !== "string" || !Object.hasOwn(pointCounts, entity.type)
      || typeof entity.color !== "string" || !color.test(entity.color)
      || (entity.text !== undefined && typeof entity.text !== "string")
      || (entity.oriented !== undefined && (version < 4 || entity.type !== "ellipse" || entity.oriented !== true))
      || !Array.isArray(entity.points)) invalid();
    const type = entity.type as keyof typeof pointCounts;
    pointsTotal += entity.points.length;
    if (pointsTotal > MAX_POINTS || entity.points.length < pointCounts[type] || (type === "line" && entity.points.length !== 2)) invalid();
    const points = entity.points.map((point: unknown) => {
      if (!isRecord(point) || !finite(point.x) || !finite(point.y)) invalid();
      return { x: point.x, y: point.y };
    });
    if (type === "line" && points[0].x === points[1].x && points[0].y === points[1].y) invalid();
    identifiers.add(entity.id);
    if (entity.oriented && !validOrientedEllipse(points)) invalid();
    const style = entity.textStyle;
    if (style !== undefined && (version < 5 || !validTextStyle(style, type, entity.text))) invalid();
    const paragraph = style?.paragraph;
    const dim=entity.dimension;
    if(type==="insert" ? version<10 || typeof entity.block!=="string" : entity.block!==undefined) invalid();
    const hatch=entity.hatch;
    if(type==="hatch"){
      if(version<12 || !validHatch(hatch,points) || (version<13 && hatch.lines!==undefined)) invalid();
    } else if(hatch!==undefined) invalid();
    const angular=entity.angular;
    if ((angular!==undefined || type==="dimAngular") && (version<9 || !validAngular(angular,type,points) || angular.refs.includes(entity.id))) invalid();
    const radial=entity.radial;
    if (radial!==undefined && (version<8 || !validRadial(radial,type,points) || radial.source===entity.id)) invalid();
    if (dim!==undefined && (version<7 || !validDimension(dim,type,points.length))) invalid();
    if (paragraph && version < 6) invalid();
    return { id: entity.id, layerId: entity.layerId, type, points, color: entity.color, text: entity.text,
      ...(type==="insert"?{block:entity.block as string}:{}),
      ...(hatch?{hatch:{loops:hatch.loops,opacity:hatch.opacity,...(hatch.lines?{lines:{angle:hatch.lines.angle,spacing:hatch.lines.spacing}}:{})}}:{}),
      ...(angular ? {angular:{refs:angular.refs,precision:angular.precision,style:angular.style}} : {}),
      ...(radial ? {radial:{source:radial.source,curve:radial.curve,position:radial.position,precision:radial.precision,style:radial.style}} : {}),
      ...(dim ? {dimension:{axis:dim.axis,offset:dim.offset,precision:dim.precision,style:dim.style,
        refs:dim.refs.map(ref=>ref && {id:ref.id,end:ref.end})}} : {}),
      ...(style ? {textStyle: {height: style.height, angle: style.angle, align: style.align,
        ...(paragraph ? {paragraph:{width:paragraph.width, spacing:paragraph.spacing}} : {})}} : {}),
      ...(entity.oriented ? { oriented: true } : {}) };
  });
}

import {validPresets} from "./paperPresets.ts";

export function encodeDrawingSnapshot({ document, sheet }: DrawingDraft): string {
  const { id, revision, units, layers, activeLayerId, entities } = document;
  const nested=document.blocks?.some(d=>d.members.some(m=>m.type==="insert"));
  const version = document.presets?.length ? 14 : entities.some(e=>e.hatch?.lines) ? 13 : entities.some(e=>e.hatch) ? 12 : nested ? 11 : document.blocks?.length ? 10 : entities.some(e=>e.angular) ? 9 : entities.some(e=>e.radial) ? 8 : entities.some(e=>e.dimension) ? 7 : entities.some(e => e.textStyle?.paragraph) ? 6 : entities.some(e => e.textStyle) ? 5 : entities.some(({ oriented }) => oriented) ? 4 : layers.length > 1 ? 3 : units === "unitless" ? 1 : 2;
  const { createdAt, measurementPins, markups, calibration } = sheet;
  const text = JSON.stringify({
    format: FORMAT, version,
    document: { id, revision, units, layers, ...(version===14?{presets:document.presets}:{}), ...(version>=10?{blocks:document.blocks}:{}), ...(version >= 3 ? { activeLayerId } : {}), entities },
    sheet: { createdAt, measurementPins, markups: markups ?? [], calibration },
  });
  // Validate before offering a download or replacing the last recoverable revision.
  decodeDrawingSnapshot(text);
  return text;
}

export function decodeDrawingSnapshot(text: string): DrawingDraft {
  if (typeof text !== "string") invalid();
  if (new Blob([text]).size > MAX_SNAPSHOT_BYTES) throw new DrawingSnapshotError("size");
  let input: unknown;
  try { input = JSON.parse(text); } catch { invalid(); }
  if (!isRecord(input) || input.format !== FORMAT) invalid();
  const version = input.version;
  if (typeof version!=="number" || !Number.isInteger(version) || version<1 || version>14) throw new DrawingSnapshotError("version");
  if (!isRecord(input.document) || !isRecord(input.sheet)) invalid();
  const { id, revision, units, layers, entities } = input.document;
  if (typeof id !== "string" || !documentId.test(id) || !finite(revision) || !Number.isSafeInteger(revision) || revision < 0
    || (units !== "unitless" && (input.version === 1 || !isEngineeringUnit(units)))
    || !Array.isArray(layers) || layers.length > MAX_DRAWING_LAYERS || (version < 3 && layers.length !== 1)
    || !isRecord(layers[0]) || layers[0].id !== "0" || layers[0].name !== "0") invalid();
  const layerIds = new Set<string>();
  const layerNames = new Set<string>();
  const parsedLayers = layers.map((layer): DrawingLayer => {
    if (!isRecord(layer) || typeof layer.id !== "string" || !documentId.test(layer.id) || layerIds.has(layer.id)
      || typeof layer.name !== "string" || !validDrawingLayerName(layer.name) || layerNames.has(layer.name.toLowerCase())
      || (layer.visible !== undefined && (version < 3 || typeof layer.visible !== "boolean"))) invalid();
    layerIds.add(layer.id);
    layerNames.add(layer.name.toLowerCase());
    return { id: layer.id, name: layer.name, ...(layer.visible === undefined ? {} : { visible: layer.visible }) };
  });
  const activeLayerId = version >= 3 ? input.document.activeLayerId : "0";
  if (typeof activeLayerId !== "string" || !parsedLayers.some((layer) => layer.id === activeLayerId && layer.visible !== false)) invalid();
  const { createdAt, measurementPins, markups, calibration } = input.sheet;
  if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))
    || !Array.isArray(measurementPins) || !measurementPins.every(validPin)
    || !Array.isArray(markups) || !markups.every(validMarkup)
    || (calibration !== undefined && !isCalibration(calibration))) invalid();
  const presets=input.document.presets;
  if(version===14 ? !validPresets(presets) || !presets.length : presets!==undefined) invalid();
  const parsed=validateEntities(entities,layerIds,version);
  const blocks=input.document.blocks;
  if(version>=10){
    if(version>=12 && blocks===undefined){
      if(parsed.some(e=>e.type==="insert")) invalid();
    } else if(!Array.isArray(blocks) || (version<12 && !blocks.length) || !validBlocks(blocks,parsed)) invalid();
  } else if(blocks!==undefined) invalid();
  if(version===10 && Array.isArray(blocks) && blocks.some(d=>d.members.some((m:{type:string})=>m.type==="insert"))) invalid();
  return {
    document: { ...createDrawingDocument(id), revision, units, ...(validPresets(presets)?{presets}:{}), layers: parsedLayers, activeLayerId, entities: parsed,
      ...(Array.isArray(blocks)?{blocks}:{}) },
    sheet: { createdAt, measurementPins, markups, calibration },
  };
}
