export type CadToolId =
  | 'pan'
  | 'select'
  | 'line'
  | 'polyline'
  | 'rectangle'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | 'freehand'
  | 'move'
  | 'copy'
  | 'offset'
  | 'rotate'
  | 'scale'
  | 'mirror'
  | 'erase'
  | 'distance'
  | 'angle'
  | 'coordinate'
  | 'area'
  | 'dim_linear'
  | 'dim_aligned'
  | 'dim_radius'
  | 'arc_length'
  | 'object_info';

export interface CadPoint {
  x: number;
  y: number;
}

export interface CadEntity {
  id: string;
  type: 'line' | 'polyline' | 'rectangle' | 'circle' | 'arc' | 'ellipse' | 'freehand' | 'dimension';
  layer: string;
  points: CadPoint[];
  radius?: number;
  radiusX?: number;
  radiusY?: number;
  majorAxis?: CadPoint;
  axisRatio?: number;
  startAngle?: number;
  endAngle?: number;
  label?: string;
  boqTagged?: boolean;
}

export interface CadBoqPayload {
  id: string;
  name: string;
  unit: 'm' | 'm2' | 'pcs';
  quantity: number;
  sourceEntityId?: string;
}

export const fmtNum = (val: number, decimals = 2): string => {
  if (!Number.isFinite(val)) return '0';
  const fixed = Number(val.toFixed(decimals));
  return fixed.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
};

export const dist2D = (a: CadPoint, b: CadPoint): number => Math.hypot(b.x - a.x, b.y - a.y);

export const calcEntityLength = (ent: CadEntity): number => {
  if (ent.type === 'line' && ent.points.length >= 2) {
    return dist2D(ent.points[0], ent.points[1]);
  }
  if ((ent.type === 'polyline' || ent.type === 'freehand') && ent.points.length >= 2) {
    let sum = 0;
    for (let i = 1; i < ent.points.length; i++) {
      sum += dist2D(ent.points[i - 1], ent.points[i]);
    }
    return sum;
  }
  if (ent.type === 'rectangle' && ent.points.length >= 2) {
    const w = Math.abs(ent.points[1].x - ent.points[0].x);
    const h = Math.abs(ent.points[1].y - ent.points[0].y);
    return 2 * (w + h);
  }
  if (ent.type === 'circle' && typeof ent.radius === 'number') {
    return 2 * Math.PI * ent.radius;
  }
  if (ent.type === 'arc' && typeof ent.radius === 'number') {
    const sa = ent.startAngle ?? 0;
    const ea = ent.endAngle ?? Math.PI / 2;
    return Math.abs(ea - sa) * ent.radius;
  }
  return 0;
};

export const calcEntityArea = (ent: CadEntity): number => {
  if (ent.type === 'rectangle' && ent.points.length >= 2) {
    return Math.abs(ent.points[1].x - ent.points[0].x) * Math.abs(ent.points[1].y - ent.points[0].y);
  }
  if (ent.type === 'circle' && typeof ent.radius === 'number') {
    return Math.PI * ent.radius * ent.radius;
  }
  if (ent.type === 'ellipse') {
    return Math.PI * (ent.radiusX ?? 0) * (ent.radiusY ?? 0);
  }
  if (ent.type === 'polyline' && ent.points.length >= 3) {
    let area = 0;
    const n = ent.points.length;
    for (let i = 0; i < n; i++) {
      const p1 = ent.points[i];
      const p2 = ent.points[(i + 1) % n];
      area += p1.x * p2.y - p2.x * p1.y;
    }
    return Math.abs(area) / 2;
  }
  return 0;
};

export const applyModifyToEntity = (
  ent: CadEntity,
  op: Extract<CadToolId, 'move' | 'copy' | 'offset' | 'rotate' | 'scale' | 'mirror' | 'erase'>,
  params: { dx?: number; dy?: number; angleDeg?: number; factor?: number; offsetDist?: number; axisY?: number }
): CadEntity[] => {
  if (op === 'erase') return [];

  const dx = params.dx ?? 0;
  const dy = params.dy ?? 0;

  if (op === 'move') {
    return [
      {
        ...ent,
        id: ent.id,
        points: ent.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      },
    ];
  }

  if (op === 'copy' || op === 'offset') {
    const shiftX = op === 'offset' ? (params.offsetDist ?? dx) : dx;
    const shiftY = op === 'offset' ? 0 : dy;
    const cloned: CadEntity = {
      ...ent,
      id: `${ent.type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      points: ent.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
      radius:
        op === 'offset' && typeof ent.radius === 'number'
          ? Math.max(0.01, ent.radius + (params.offsetDist ?? 0.5))
          : ent.radius,
    };
    return [ent, cloned];
  }

  const origin = ent.points[0] ?? { x: 0, y: 0 };

  if (op === 'rotate') {
    const rad = ((params.angleDeg ?? 90) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return [
      {
        ...ent,
        points: ent.points.map((p) => {
          const rx = p.x - origin.x;
          const ry = p.y - origin.y;
          return {
            x: origin.x + rx * cos - ry * sin,
            y: origin.y + rx * sin + ry * cos,
          };
        }),
      },
    ];
  }

  if (op === 'scale') {
    const s = params.factor && params.factor > 0 ? params.factor : 1;
    return [
      {
        ...ent,
        points: ent.points.map((p) => ({
          x: origin.x + (p.x - origin.x) * s,
          y: origin.y + (p.y - origin.y) * s,
        })),
        radius: typeof ent.radius === 'number' ? ent.radius * s : ent.radius,
        radiusX: typeof ent.radiusX === 'number' ? ent.radiusX * s : ent.radiusX,
        radiusY: typeof ent.radiusY === 'number' ? ent.radiusY * s : ent.radiusY,
      },
    ];
  }

  if (op === 'mirror') {
    const axisY = params.axisY ?? origin.y;
    return [
      ent,
      {
        ...ent,
        id: `${ent.type}_mir_${Date.now()}`,
        points: ent.points.map((p) => ({ x: p.x, y: 2 * axisY - p.y })),
      },
    ];
  }

  return [ent];
};

export const buildDxfFromEntities = (entities: CadEntity[], unitCode?: number, layers?: readonly { name: string; visible?: boolean }[]): string => {
  const lines: string[] = ['0', 'SECTION', '2', 'HEADER'];
  if (unitCode !== undefined || layers || entities.some(({ type }) => type === 'arc' || type === 'ellipse')) lines.push('9', '$ACADVER', '1', 'AC1015');
  if (unitCode !== undefined) lines.push('9', '$INSUNITS', '70', String(unitCode));
  lines.push('0', 'ENDSEC');
  if (layers) {
    lines.push('0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', String(layers.length));
    for (const { name, visible } of layers) {
      lines.push('0', 'LAYER', '100', 'AcDbSymbolTableRecord', '100', 'AcDbLayerTableRecord', '2', name, '70', '0', '62', visible === false ? '-7' : '7', '6', 'CONTINUOUS');
    }
    lines.push('0', 'ENDTAB', '0', 'ENDSEC');
  }
  lines.push('0', 'SECTION', '2', 'ENTITIES');
  for (const ent of entities) {
    const layer = ent.layer || '0';
    if (ent.type === 'line' && ent.points.length >= 2) {
      lines.push(
        '0', 'LINE', '8', layer,
        '10', String(ent.points[0].x), '20', String(ent.points[0].y), '30', '0',
        '11', String(ent.points[1].x), '21', String(ent.points[1].y), '31', '0'
      );
    } else if ((ent.type === 'polyline' || ent.type === 'rectangle' || ent.type === 'freehand') && ent.points.length >= 2) {
      const pts =
        ent.type === 'rectangle' && ent.points.length >= 2
          ? [
              ent.points[0],
              { x: ent.points[1].x, y: ent.points[0].y },
              ent.points[1],
              { x: ent.points[0].x, y: ent.points[1].y },
            ]
          : ent.points;
      const last = pts.at(-1)!;
      const repeatedStart = pts.length > 3 && last.x === pts[0].x && last.y === pts[0].y;
      const closed = ent.type === 'rectangle' || repeatedStart;
      const vertices = repeatedStart ? pts.slice(0, -1) : pts;
      lines.push('0', 'LWPOLYLINE', '8', layer, '90', String(vertices.length), '70', closed ? '1' : '0');
      for (const p of vertices) {
        lines.push('10', String(p.x), '20', String(p.y));
      }
    } else if ((ent.type === 'circle' || ent.type === 'arc') && ent.points.length >= 1 && typeof ent.radius === 'number') {
      lines.push(
        '0', ent.type === 'arc' ? 'ARC' : 'CIRCLE', '8', layer,
        '10', String(ent.points[0].x), '20', String(ent.points[0].y), '30', '0',
        '40', String(ent.radius)
      );
      if (ent.type === 'arc') {
        const degrees = (radians: number) => String((radians * 180 / Math.PI + 360) % 360);
        lines.push('50', degrees(ent.startAngle ?? 0), '51', degrees(ent.endAngle ?? 0));
      }
    } else if (ent.type === 'ellipse' && ent.points.length && ent.majorAxis && ent.axisRatio) {
      lines.push('0', 'ELLIPSE', '8', layer,
        '10', String(ent.points[0].x), '20', String(ent.points[0].y), '30', '0',
        '11', String(ent.majorAxis.x), '21', String(ent.majorAxis.y), '31', '0',
        '40', String(ent.axisRatio), '41', '0', '42', String(2 * Math.PI));
    }
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
};

export interface ToolExecutionResult {
  handled: boolean;
  statusText: string;
  nextEntities?: CadEntity[];
  boqItem?: CadBoqPayload;
  dxfContent?: string;
}

export const executeDedicatedTool = (params: {
  tool: CadToolId;
  points: CadPoint[];
  entities: CadEntity[];
  selectedId?: string | null;
  numericValue?: number;
  secondaryValue?: number;
  activeLayer?: string;
  textNote?: string;
}): ToolExecutionResult => {
  const {
    tool,
    points,
    entities,
    selectedId,
    numericValue,
    secondaryValue,
    activeLayer = '0',
    textNote = '',
  } = params;

  const target =
    entities.find((e) => e.id === selectedId) ?? entities[entities.length - 1] ?? null;

  // 1) أدوات الرسم الهندسي المباشر
  if (tool === 'line' && points.length >= 2) {
    const ent: CadEntity = {
      id: `line_${Date.now()}`,
      type: 'line',
      layer: activeLayer,
      points: [points[0], points[1]],
    };
    return {
      handled: true,
      statusText: `Line: ${fmtNum(calcEntityLength(ent))} m`,
      nextEntities: [...entities, ent],
    };
  }

  if (tool === 'rectangle' && points.length >= 2) {
    const p1 = points[0];
    const p2 =
      typeof numericValue === 'number' && numericValue > 0
        ? {
            x: p1.x + numericValue,
            y: p1.y + (typeof secondaryValue === 'number' && secondaryValue > 0 ? secondaryValue : numericValue),
          }
        : points[1];
    const ent: CadEntity = {
      id: `rect_${Date.now()}`,
      type: 'rectangle',
      layer: activeLayer,
      points: [p1, p2],
    };
    return {
      handled: true,
      statusText: `Rect Area: ${fmtNum(calcEntityArea(ent))} m2`,
      nextEntities: [...entities, ent],
    };
  }

  if (tool === 'circle' && points.length >= 1) {
    const r =
      typeof numericValue === 'number' && numericValue > 0
        ? numericValue
        : points.length >= 2
          ? Math.max(0.01, dist2D(points[0], points[1]))
          : 1;
    const ent: CadEntity = {
      id: `circ_${Date.now()}`,
      type: 'circle',
      layer: activeLayer,
      points: [points[0]],
      radius: r,
    };
    return {
      handled: true,
      statusText: `Circle R=${fmtNum(r)}`,
      nextEntities: [...entities, ent],
    };
  }

  if ((tool === 'polyline' || tool === 'freehand') && points.length >= 2) {
    const ent: CadEntity = {
      id: `${tool}_${Date.now()}`,
      type: tool,
      layer: activeLayer,
      points: [...points],
      label: textNote || undefined,
    };
    return {
      handled: true,
      statusText: `${tool === 'polyline' ? 'Polyline' : 'Freehand'}: ${fmtNum(calcEntityLength(ent))} m`,
      nextEntities: [...entities, ent],
    };
  }

  // 2) أدوات التعديل الـ 7 الإجبارية
  if (
    (tool === 'move' ||
      tool === 'copy' ||
      tool === 'offset' ||
      tool === 'rotate' ||
      tool === 'scale' ||
      tool === 'mirror' ||
      tool === 'erase') &&
    target
  ) {
    const v = typeof numericValue === 'number' && Number.isFinite(numericValue) ? numericValue : undefined;
    const modified = applyModifyToEntity(target, tool, {
      dx: v ?? (points.length >= 2 ? points[1].x - points[0].x : 1),
      dy: points.length >= 2 ? points[1].y - points[0].y : 0,
      angleDeg: v ?? 90,
      factor: v && v > 0 ? v : 1.25,
      offsetDist: v ?? 0.5,
      axisY: points[0]?.y ?? target.points[0]?.y ?? 0,
    });
    const replaced: CadEntity[] = [];
    for (const item of entities) {
      if (item.id === target.id) {
        replaced.push(...modified);
      } else {
        replaced.push(item);
      }
    }
    return {
      handled: true,
      statusText: `Applied ${tool.toUpperCase()}`,
      nextEntities: replaced,
    };
  }

  // 3) أدوات القياس والأبعاد والربط المباشر بـ BOQ
  if (tool === 'distance' && points.length >= 2) {
    const d = dist2D(points[0], points[1]);
    return {
      handled: true,
      statusText: `Distance: ${fmtNum(d)} m`,
      boqItem: {
        id: `boq_dist_${Date.now()}`,
        name: textNote || `Distance (${fmtNum(d)} m)`,
        unit: 'm',
        quantity: Number(d.toFixed(2)),
        sourceEntityId: target?.id,
      },
    };
  }

  if (tool === 'area' && (points.length >= 3 || target)) {
    const areaVal =
      points.length >= 3
        ? calcEntityArea({
            id: 'poly_area_tmp',
            type: 'polyline',
            layer: activeLayer,
            points,
          })
        : target
          ? calcEntityArea(target)
          : 0;
    return {
      handled: true,
      statusText: `Area: ${fmtNum(areaVal)} m2`,
      boqItem: {
        id: `boq_area_${Date.now()}`,
        name: textNote || `Area (${fmtNum(areaVal)} m2)`,
        unit: 'm2',
        quantity: Number(areaVal.toFixed(2)),
        sourceEntityId: target?.id,
      },
    };
  }

  if (tool === 'object_info' && target) {
    const len = calcEntityLength(target);
    const ar = calcEntityArea(target);
    return {
      handled: true,
      statusText: `Info [${target.type}]: L=${fmtNum(len)}m, A=${fmtNum(ar)}m2`,
    };
  }

  return {
    handled: false,
    statusText: `Ready: ${tool}`,
  };
};

export type PageDisplayMode = 'single' | 'all_sheets';

export interface SheetPageView {
  pageIndex: number;
  totalPages: number;
  zoomPercent: number;
  effectiveDpr: number;
}

export const computeHighDpiScale = (
  zoomPercent: number,
  devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
): number => {
  const safeZoom = Math.max(10, Math.min(800, Number.isFinite(zoomPercent) ? zoomPercent : 100));
  const safeDpr = Math.max(1, Math.min(4, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1));
  return Number(((safeZoom / 100) * safeDpr).toFixed(3));
};

export const getPagesLayoutConfig = (
  mode: PageDisplayMode,
  totalPages: number,
  activePage: number,
  zoomPercent: number
): {
  mode: PageDisplayMode;
  visiblePages: number[];
  activePage: number;
  renderScale: number;
} => {
  const safeTotal = Math.max(1, Math.floor(totalPages || 1));
  const safeActive = Math.max(1, Math.min(safeTotal, Math.floor(activePage || 1)));
  const renderScale = computeHighDpiScale(zoomPercent);

  if (mode === 'all_sheets') {
    const all: number[] = [];
    for (let i = 1; i <= safeTotal; i++) {
      all.push(i);
    }
    return {
      mode: 'all_sheets',
      visiblePages: all,
      activePage: safeActive,
      renderScale,
    };
  }

  return {
    mode: 'single',
    visiblePages: [safeActive],
    activePage: safeActive,
    renderScale,
  };
};
