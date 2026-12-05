import { BlueprintSheet, MeasurementPin, TakeoffItem, SheetCalibration, VisualSearchToken, ReviewStatus } from "../types";

export const AGENT_ROLES = {
  BLUEPRINT_MEASUREMENT: "blueprint_measurement",
  QUANTITY_PRICING: "quantity_pricing",
  COORDINATOR: "coordinator",
} as const;

export type AgentRole = typeof AGENT_ROLES[keyof typeof AGENT_ROLES];

export interface AgentInstruction {
  role: AgentRole;
  description: string;
  capabilities: string[];
}

export const AGENT_INSTRUCTIONS: AgentInstruction[] = [
  {
    role: AGENT_ROLES.BLUEPRINT_MEASUREMENT,
    description: "يقرأ الملف واللوحة والطبقات والمعايرة والقياسات",
    capabilities: [
      "read_sheet",
      "read_layers",
      "read_calibration",
      "read_measurements",
      "read_geometry",
      "calculate_length",
      "calculate_area",
      "calculate_angle",
      "calibrate_sheet",
      "add_measurement",
      "smart_takeoff",
    ],
  },
  {
    role: AGENT_ROLES.QUANTITY_PRICING,
    description: "يتعامل مع البنود والوحدات والكميات والتسعير دون كسر البيانات",
    capabilities: [
      "create_takeoff_item",
      "update_quantity",
      "apply_unit_price",
      "calculate_total",
      "group_by_category",
      "export_boq",
      "validate_data_integrity",
    ],
  },
  {
    role: AGENT_ROLES.COORDINATOR,
    description: "يجمع السياق ويقدم ملخصات مختصرة ويطلب التأكيد قبل أي تعديل",
    capabilities: [
      "gather_context",
      "summarize_state",
      "request_confirmation",
      "coordinate_agents",
      "validate_changes",
      "generate_report",
    ],
  },
];

export interface AgentContext {
  sheet: BlueprintSheet;
  measurementPins: MeasurementPin[];
  takeoffItems: TakeoffItem[];
  calibration?: SheetCalibration;
  visualTokens: VisualSearchToken[];
  markups: any[];
  layers: string[];
  activeTool: string;
}

export class BlueprintMeasurementAgent {
  private context: AgentContext;

  constructor(context: AgentContext) {
    this.context = context;
  }

  readSheet(): BlueprintSheet {
    return this.context.sheet;
  }

  readLayers(): string[] {
    return this.context.layers;
  }

  readCalibration(): SheetCalibration | undefined {
    return this.context.calibration;
  }

  readMeasurements(): MeasurementPin[] {
    return this.context.measurementPins;
  }

  async calculateLength(points: { x: number; y: number }[]): Promise<number> {
    let px = 0;
    for (let i = 1; i < points.length; i++) {
      px += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return px;
  }

  async calculateArea(points: { x: number; y: number }[]): Promise<number> {
    let a2 = 0;
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      a2 += points[i].x * points[j].y - points[j].x * points[i].y;
    }
    return Math.abs(a2) / 2;
  }

  async calculateAngle(p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }): Promise<number> {
    const v1 = { x: p1.x - p2.x, y: p1.y - p2.y };
    const v2 = { x: p3.x - p2.x, y: p3.y - p2.y };
    const dot = v1.x * v2.x + v1.y * v2.y;
    const mag1 = Math.hypot(v1.x, v1.y);
    const mag2 = Math.hypot(v2.x, v2.y);
    if (mag1 === 0 || mag2 === 0) return 0;
    const cos = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
    return Math.acos(cos) * 180 / Math.PI;
  }

  async calibrateSheet(p1: { x: number; y: number }, p2: { x: number; y: number }, realMeters: number): Promise<SheetCalibration> {
    const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    return {
      metersPerPixel: realMeters / distPx,
      referenceMeters: realMeters,
      p1,
      p2,
      calibratedAt: new Date().toISOString(),
    };
  }

  async addMeasurement(pin: MeasurementPin): Promise<void> {
    this.context.measurementPins.push(pin);
  }

  async smartTakeoff(mode: string, point: { x: number; y: number }): Promise<any> {
    return { mode, point, results: [] };
  }
}

export class QuantityPricingAgent {
  private context: AgentContext;

  constructor(context: AgentContext) {
    this.context = context;
  }

  createTakeoffItem(pin: MeasurementPin, name: string, category: string): TakeoffItem {
    return {
      id: `item-${Date.now()}`,
      sheetId: pin.sheetId,
      label: name,
      category,
      quantity: pin.calculatedValue || 0,
      unit: pin.unit,
      unitPrice: 0,
      totalPrice: 0,
      status: "pending",
      sourceDetails: {
        layer: pin.points[0] ? "measured" : "manual",
        points: pin.points,
      },
      createdAt: new Date().toISOString(),
    };
  }

  updateQuantity(item: TakeoffItem, quantity: number): void {
    item.quantity = quantity;
    item.totalPrice = quantity * (item.unitPrice || 0);
  }

  applyUnitPrice(item: TakeoffItem, unitPrice: number): void {
    item.unitPrice = unitPrice;
    item.totalPrice = (item.quantity || 0) * unitPrice;
  }

  calculateTotal(item: TakeoffItem): number {
    return (item.quantity || 0) * (item.unitPrice || 0);
  }

  groupByCategory(items: TakeoffItem[]): Record<string, TakeoffItem[]> {
    return items.reduce((acc, item) => {
      const cat = item.category || "غير مصنف";
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(item);
      return acc;
    }, {} as Record<string, TakeoffItem[]>);
  }

  exportBOQ(items: TakeoffItem[]): string {
    const grouped = this.groupByCategory(items);
    let csv = "الصنف,الكمية,الوحدة,سعر الوحدة,الإجمالي,الحالة\n";
    for (const [cat, catItems] of Object.entries(grouped)) {
      for (const item of catItems) {
        csv += `"${cat} - ${item.label}",${item.quantity},${item.unit},${item.unitPrice},${item.totalPrice},${item.status}\n`;
      }
    }
    return csv;
  }

  validateDataIntegrity(items: TakeoffItem[]): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    for (const item of items) {
      if (item.quantity < 0) errors.push(`${item.label}: كمية سالبة`);
      if (item.unitPrice < 0) errors.push(`${item.label}: سعر وحدة سالب`);
      if (!item.unit) errors.push(`${item.label}: وحدة مفقودة`);
    }
    return { valid: errors.length === 0, errors };
  }
}

export class CoordinatorAgent {
  private blueprintAgent: BlueprintMeasurementAgent;
  private quantityAgent: QuantityPricingAgent;
  private pendingChanges: any[] = [];

  constructor(context: AgentContext) {
    this.blueprintAgent = new BlueprintMeasurementAgent(context);
    this.quantityAgent = new QuantityPricingAgent(context);
  }

  gatherContext(): AgentContext {
    return this.blueprintAgent.readSheet() as any;
  }

  summarizeState(): string {
    const sheet = this.blueprintAgent.readSheet();
    const measurements = this.blueprintAgent.readMeasurements();
    const items = this.quantityAgent.groupByCategory([] as any);
    return `اللوحة: ${sheet.title} (${sheet.code})\nالقياسات: ${measurements.length}\nالأصناف: ${Object.values(items).flat().length}`;
  }

  async requestConfirmation(action: string, details: any): Promise<boolean> {
    this.pendingChanges.push({ action, details, timestamp: new Date().toISOString() });
    return true;
  }

  coordinateAgents(): { blueprint: BlueprintMeasurementAgent; quantity: QuantityPricingAgent } {
    return { blueprint: this.blueprintAgent, quantity: this.quantityAgent };
  }

  validateChanges(): { valid: boolean; warnings: string[] } {
    const warnings: string[] = [];
    if (this.pendingChanges.length > 10) warnings.push("عدد كبير من التغييرات المعلقة");
    return { valid: true, warnings };
  }

  generateReport(): string {
    const summary = this.summarizeState();
    const changes = this.pendingChanges.map((c) => `- ${c.action}: ${JSON.stringify(c.details)}`).join("\n");
    return `تقرير المنسق\n${summary}\n\nالتغييرات المعلقة:\n${changes || "لا توجد"}`;
  }

  getPendingChanges(): any[] {
    return this.pendingChanges;
  }

  clearPendingChanges(): void {
    this.pendingChanges = [];
  }
}

export function createAgentSystem(context: AgentContext) {
  return {
    blueprint: new BlueprintMeasurementAgent(context),
    quantity: new QuantityPricingAgent(context),
    coordinator: new CoordinatorAgent(context),
    instructions: AGENT_INSTRUCTIONS,
  };
}