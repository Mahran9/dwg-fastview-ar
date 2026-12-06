export interface DxfStatistics {
  lines: number;
  polylines: number;
  circles: number;
  arcs: number;
  hatches: number;
  texts: number;
  mtexts: number;
  inserts: number;
  layers: number;
  blocks: number;
  totalEntities: number;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number };
}

interface DxfStatisticsSource {
  geom?: unknown;
  entityCounts?: Record<string, number>;
  layerNames?: string[];
  inserts?: { name: string }[];
  bounds?: DxfStatistics["bounds"];
}

export function computeDxfStatistics(dxfTool: DxfStatisticsSource | null | undefined): DxfStatistics | null {
  if (!dxfTool?.geom) return null;

  const entityCounts = dxfTool.entityCounts || {};
  return {
    lines: entityCounts.LINE || 0,
    polylines: (entityCounts.LWPOLYLINE || 0) + (entityCounts.POLYLINE || 0),
    circles: entityCounts.CIRCLE || 0,
    arcs: entityCounts.ARC || 0,
    hatches: entityCounts.HATCH || 0,
    texts: (entityCounts.TEXT || 0) + (entityCounts.ATTRIB || 0),
    mtexts: entityCounts.MTEXT || 0,
    inserts: entityCounts.INSERT || 0,
    layers: (dxfTool.layerNames || []).length,
    blocks: new Set((dxfTool.inserts || []).map((insert) => insert.name)).size,
    totalEntities: Object.values(entityCounts).reduce((sum, count) => sum + count, 0),
    bounds: dxfTool.bounds,
  };
}
