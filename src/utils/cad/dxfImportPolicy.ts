export const DXF_MAX_BYTES = 32 * 1024 * 1024;
export const DXF_IMPORT_TIMEOUT_MS = 15_000;
const MAX_GROUPS = 1_000_000;
const MAX_RECORDS = 100_000;
const MAX_RECORD_GROUPS = 48_000;
const MAX_LINE = 65_536;
const MAX_COORDINATE = 1e12;
const MAX_DEPTH = 8;
const MAX_INSERT_INSTANCES = 2_500;
const MAX_RENDER_POINTS = 1_000_000;

export type DxfImportCode =
  | "empty" | "size" | "binary" | "dwg" | "format" | "numeric" | "complexity"
  | "blocks" | "no-geometry" | "timeout" | "worker" | "cancelled";

export class DxfImportError extends Error {
  readonly code: DxfImportCode;
  constructor(code: DxfImportCode) {
    super(code);
    this.code = code;
  }
}

export function checkDxfSize(size: number): void {
  if (!size) throw new DxfImportError("empty");
  if (size > DXF_MAX_BYTES) throw new DxfImportError("size");
}

/** Bounds resource use before the tolerant reader creates entity arrays. */
export function checkDxfText(text: string): void {
  let cursor = 0, groups = 0, records = 0, fields = 0;
  let sectionPending = false, sawEntities = false;
  let section = "", record = "", headerVariable = "";
  const line = () => {
    const start = cursor;
    const next = text.indexOf("\n", start);
    const end = next === -1 ? text.length : next;
    if (end - start > MAX_LINE) throw new DxfImportError("complexity");
    cursor = end + 1;
    return text.slice(start, end);
  };
  while (cursor < text.length) {
    const codeText = line().trim();
    if (!/^-?\d{1,4}$/.test(codeText)) continue;
    if (cursor >= text.length) break;
    const code = Number(codeText);
    const value = line().trim();
    if (++groups > MAX_GROUPS || ++fields > MAX_RECORD_GROUPS) throw new DxfImportError("complexity");
    if (sectionPending && code === 2) {
      section = value.toUpperCase();
      if (section === "ENTITIES") sawEntities = true;
    }
    sectionPending = code === 0 && value.toUpperCase() === "SECTION";
    if (code === 0) {
      if (++records > MAX_RECORDS) throw new DxfImportError("complexity");
      fields = 0;
      record = value.toUpperCase();
      if (record === "EOF") break;
      if (record === "ENDSEC") section = "";
      headerVariable = "";
    }
    if (section === "HEADER" && code === 9) headerVariable = value.toUpperCase();
    // Real-number group codes. A malformed coordinate must not become a zero in the reader.
    if ((code >= 10 && code <= 59) || (code >= 110 && code <= 149)
      || (code >= 210 && code <= 239) || (code >= 460 && code <= 469)
      || (code >= 1010 && code <= 1059)) {
      const number = Number(value);
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))
        throw new DxfImportError("numeric");
      if (Math.abs(number) > MAX_COORDINATE) {
        // Desktop CAD writes sentinel extents for an empty paper space.
        const paperExtent = section === "HEADER" && [10, 20, 30].includes(code) &&
          (headerVariable === "$PEXTMIN" && number === 1e20 || headerVariable === "$PEXTMAX" && number === -1e20);
        const layoutExtent = section === "OBJECTS" && record === "LAYOUT" &&
          (number === 1e20 && [14, 24, 34].includes(code) || number === -1e20 && [15, 25, 35].includes(code));
        if (!paperExtent && !layoutExtent) throw new DxfImportError("numeric");
      }
    }
  }
  if (!sawEntities) throw new DxfImportError("format");
}

function polylineCost(vertices: any[] | undefined): number {
  return (vertices || []).reduce((sum, vertex) => sum + (vertex.bulge ? 73 : 1), 1);
}

function geometryCost(entity: any): number {
  switch (entity.type) {
    case "LWPOLYLINE": case "POLYLINE": case "LEADER":
      return polylineCost(entity.vertices);
    case "CIRCLE": case "ARC": case "ELLIPSE": case "SPLINE":
      return 128;
    case "HATCH": {
      const boundaries = entity.boundaryPaths || [];
      if (boundaries.length > 128) throw new DxfImportError("complexity");
      return boundaries.reduce((sum: number, boundary: any) => sum
        + polylineCost(boundary.polylineVertices || boundary.vertices)
        + (boundary.edges?.length || 0) * 128, 1);
    }
    default:
      return 8 + (entity.attribs?.length || 0);
  }
}

/** Caps estimated geometry for the display-list and block quantities built after import. */
export function checkDxfExpansion(parsed: { entities: any[]; blocks: Record<string, any> }): void {
  const memo = new Map<string, { points: number; depth: number }>();
  const path = new Set<string>();
  const blocks = parsed.blocks;
  let definitionPoints = 0;
  for (const block of Object.values(blocks)) {
    for (const entity of block.entities || []) {
      definitionPoints += geometryCost(entity);
      if (definitionPoints > MAX_RENDER_POINTS) throw new DxfImportError("complexity");
    }
  }
  const measure = (entities: any[]): { points: number; depth: number } => {
    let points = 0, depth = 0;
    for (const entity of entities) {
      const ref = entity.type === "INSERT" ? entity.name : entity.type === "DIMENSION" ? entity.block : undefined;
      const block = typeof ref === "string" && Object.hasOwn(blocks, ref) ? blocks[ref] : undefined;
      if (block && !block.xref && block.entities?.length) {
        const name = String(ref);
        if (path.has(name) || path.size >= MAX_DEPTH) throw new DxfImportError("blocks");
        let estimate = memo.get(name);
        if (!estimate) {
          path.add(name);
          estimate = measure(block.entities);
          path.delete(name);
          memo.set(name, estimate);
        }
        const rows = entity.type === "INSERT" ? (entity.rowCount || 1) : 1;
        const columns = entity.type === "INSERT" ? (entity.columnCount || 1) : 1;
        const count = rows * columns;
        if (!Number.isSafeInteger(count) || rows < 1 || columns < 1 || count > MAX_INSERT_INSTANCES
          || path.size + estimate.depth + 1 > MAX_DEPTH) throw new DxfImportError("blocks");
        points += (estimate.points + 1) * count;
        depth = Math.max(depth, estimate.depth + 1);
      }
      points += geometryCost(entity);
      if (points > MAX_RENDER_POINTS) throw new DxfImportError("complexity");
    }
    return { points, depth };
  };
  measure(parsed.entities);
}
