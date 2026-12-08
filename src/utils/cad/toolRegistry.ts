// ============================================================================
// سجل الأدوات والأوامر الهندسية لصناعة المخططات - حصر الكميات / CAD (0-9)
// ============================================================================

export type DraftingCategoryId =
  | 'draw'
  | 'modify'
  | 'dimensions'
  | 'annotation'
  | 'layers'
  | 'blocks'
  | 'structural'
  | 'measure'
  | 'export';

export interface DraftingToolDefinition {
  id: string;
  code: string;
  category: DraftingCategoryId;
  nameEn: string;
  nameAr: string;
  shortcut?: string;
  supportsNumericInput?: boolean;
  requiresTwoPointsAutoFinish?: boolean;
}

export const DRAFTING_TOOL_REGISTRY: DraftingToolDefinition[] = [
  // Draw (الرسم)
  { id: 'line', code: 'LINE', category: 'draw', nameEn: 'Line', nameAr: 'خط', shortcut: 'L', supportsNumericInput: true },
  { id: 'polyline', code: 'PLINE', category: 'draw', nameEn: 'Polyline', nameAr: 'متعدد الخطوط', shortcut: 'PL', supportsNumericInput: true },
  { id: 'rectangle', code: 'RECT', category: 'draw', nameEn: 'Rectangle', nameAr: 'مستطيل', shortcut: 'REC', supportsNumericInput: true },
  { id: 'circle', code: 'CIRCLE', category: 'draw', nameEn: 'Circle', nameAr: 'دائرة', shortcut: 'C', supportsNumericInput: true },
  { id: 'arc', code: 'ARC', category: 'draw', nameEn: 'Arc', nameAr: 'قوس', shortcut: 'A', supportsNumericInput: true },
  { id: 'ellipse', code: 'ELLIPSE', category: 'draw', nameEn: 'Ellipse', nameAr: 'قطع ناقص', shortcut: 'EL', supportsNumericInput: true },
  { id: 'polygon', code: 'POLYGON', category: 'draw', nameEn: 'Polygon', nameAr: 'مضلع', shortcut: 'POL', supportsNumericInput: true },
  { id: 'spline', code: 'SPLINE', category: 'draw', nameEn: 'Spline Curve', nameAr: 'منحنى مرن', shortcut: 'SPL' },
  { id: 'construction_line', code: 'XLINE', category: 'draw', nameEn: 'Construction Line', nameAr: 'خط إنشائي', shortcut: 'XL' },
  { id: 'ray', code: 'RAY', category: 'draw', nameEn: 'Ray', nameAr: 'شعاع', shortcut: 'RAY' },
  { id: 'point', code: 'POINT', category: 'draw', nameEn: 'Point', nameAr: 'نقطة', shortcut: 'PO' },
  { id: 'hatch', code: 'HATCH', category: 'draw', nameEn: 'Hatch / Fill', nameAr: 'تهشير', shortcut: 'H' },

  // Modify (التعديل)
  { id: 'move', code: 'MOVE', category: 'modify', nameEn: 'Move', nameAr: 'تحريك', shortcut: 'M', supportsNumericInput: true },
  { id: 'copy', code: 'COPY', category: 'modify', nameEn: 'Copy', nameAr: 'نسخ', shortcut: 'CO', supportsNumericInput: true },
  { id: 'offset', code: 'OFFSET', category: 'modify', nameEn: 'Offset', nameAr: 'إزاحة موازية', shortcut: 'O', supportsNumericInput: true },
  { id: 'rotate', code: 'ROTATE', category: 'modify', nameEn: 'Rotate', nameAr: 'تدوير', shortcut: 'RO', supportsNumericInput: true },
  { id: 'scale', code: 'SCALE', category: 'modify', nameEn: 'Scale', nameAr: 'تحجيم', shortcut: 'SC', supportsNumericInput: true },
  { id: 'mirror', code: 'MIRROR', category: 'modify', nameEn: 'Mirror', nameAr: 'مرآة', shortcut: 'MI' },
  { id: 'trim', code: 'TRIM', category: 'modify', nameEn: 'Trim', nameAr: 'قص حواف', shortcut: 'TR' },
  { id: 'extend', code: 'EXTEND', category: 'modify', nameEn: 'Extend', nameAr: 'مدّ', shortcut: 'EX' },
  { id: 'fillet', code: 'FILLET', category: 'modify', nameEn: 'Fillet', nameAr: 'شطف دائري', shortcut: 'F', supportsNumericInput: true },
  { id: 'chamfer', code: 'CHAMFER', category: 'modify', nameEn: 'Chamfer', nameAr: 'شطف مستقيم', shortcut: 'CHA', supportsNumericInput: true },
  { id: 'array_rect', code: 'ARRAYRECT', category: 'modify', nameEn: 'Rectangular Array', nameAr: 'مصفوفة مستطيلة', shortcut: 'AR' },
  { id: 'erase', code: 'ERASE', category: 'modify', nameEn: 'Erase', nameAr: 'مسح', shortcut: 'E' },

  // Dimensions & Measure (الأبعاد والقياس)
  {
    id: 'distance',
    code: 'DIST',
    category: 'measure',
    nameEn: 'Distance (2 Points)',
    nameAr: 'المسافة (نقطتان)',
    shortcut: 'DI',
    requiresTwoPointsAutoFinish: true,
  },
  { id: 'area', code: 'AREA', category: 'measure', nameEn: 'Area', nameAr: 'المساحة', shortcut: 'AA' },
  { id: 'angle', code: 'ANGLE', category: 'measure', nameEn: 'Angle', nameAr: 'الزاوية', shortcut: 'ANG' },
  { id: 'coordinate', code: 'ID', category: 'measure', nameEn: 'Coordinate', nameAr: 'الإحداثيات', shortcut: 'ID' },
  { id: 'dim_linear', code: 'DIMLIN', category: 'dimensions', nameEn: 'Linear Dimension', nameAr: 'بعد خطي', shortcut: 'DLI' },
  { id: 'dim_aligned', code: 'DIMAL', category: 'dimensions', nameEn: 'Aligned Dimension', nameAr: 'بعد محاذي', shortcut: 'DAL' },
  { id: 'dim_radius', code: 'DIMRAD', category: 'dimensions', nameEn: 'Radius Dimension', nameAr: 'نصف القطر', shortcut: 'DRA' },
  { id: 'dim_diameter', code: 'DIMDIA', category: 'dimensions', nameEn: 'Diameter Dimension', nameAr: 'القطر', shortcut: 'DDI' },

  // Annotation, Layers, Blocks, Structural & Export
  { id: 'mtext', code: 'MTEXT', category: 'annotation', nameEn: 'Multiline Text', nameAr: 'نص متعدد الأسطر', shortcut: 'MT' },
  { id: 'leader', code: 'QLEADER', category: 'annotation', nameEn: 'Leader Callout', nameAr: 'قائد إشارة', shortcut: 'LE' },
  { id: 'layer_manager', code: 'LAYER', category: 'layers', nameEn: 'Layer Manager', nameAr: 'إدارة الطبقات', shortcut: 'LA' },
  { id: 'match_prop', code: 'MATCHPROP', category: 'layers', nameEn: 'Match Properties', nameAr: 'مطابقة الخصائص', shortcut: 'MA' },
  { id: 'insert_block', code: 'INSERT', category: 'blocks', nameEn: 'Insert Block', nameAr: 'إدراج كتلة', shortcut: 'I' },
  { id: 'grid_axis', code: 'AXISGRID', category: 'structural', nameEn: 'Structural Grid / Axes', nameAr: 'شبكة محاور إنشائية', shortcut: 'AX' },
  { id: 'section_cut', code: 'SECTIONPLANE', category: 'structural', nameEn: 'Section Line', nameAr: 'خط مقطع', shortcut: 'SEC' },
  { id: 'export_dxf', code: 'DXFOUT', category: 'export', nameEn: 'Export DXF', nameAr: 'تصدير DXF', shortcut: 'EXP' },
];

export const searchDraftingTools = (query: string): DraftingToolDefinition[] => {
  const q = query.trim().toLowerCase();
  if (!q) return DRAFTING_TOOL_REGISTRY;
  return DRAFTING_TOOL_REGISTRY.filter(
    (t) =>
      t.nameEn.toLowerCase().includes(q) ||
      t.nameAr.includes(q) ||
      t.code.toLowerCase().includes(q) ||
      (t.shortcut && t.shortcut.toLowerCase().includes(q))
  );
};
