// نواة طبقات المخطط وخصائص الرسم الهندسي - صناعة المخططات (0-9)

export interface CadLayerConfig {
  id: string;
  name: string;
  color: string;
  lineWeight: number;
  visible: boolean;
  locked?: boolean;
}

export const DEFAULT_DRAFTING_LAYERS: CadLayerConfig[] = [
  { id: '0', name: '0 - Base', color: '#e4e4e7', lineWeight: 1.5, visible: true },
  { id: 'STRUCT', name: 'Structural / Steel', color: '#38bdf8', lineWeight: 2, visible: true },
  { id: 'ARCH', name: 'Architectural / Walls', color: '#facc15', lineWeight: 2, visible: true },
  { id: 'DIM', name: 'Dimensions / Notes', color: '#4ade80', lineWeight: 1, visible: true },
];

export const snapCoordinate = (
  x: number,
  y: number,
  gridStep = 0.5,
  enabled = true
): { x: number; y: number } => {
  if (!enabled || !Number.isFinite(gridStep) || gridStep <= 0) {
    return { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) };
  }
  return {
    x: Number((Math.round(x / gridStep) * gridStep).toFixed(3)),
    y: Number((Math.round(y / gridStep) * gridStep).toFixed(3)),
  };
};
