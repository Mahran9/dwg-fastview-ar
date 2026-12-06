import type { BlueprintSheet, MeasurementPin, TakeoffItem } from "../types";
import { t } from "../i18n";

export function measurementPinToTakeoffItem(pin: MeasurementPin, sheet?: BlueprintSheet): TakeoffItem {
  const dimensionType = pin.type === "length" ? "linear" : pin.type === "angle" ? undefined : pin.type;
  const now = new Date().toISOString();
  return {
    id: `takeoff-${pin.id}`,
    sheetId: pin.sheetId,
    sheetCode: sheet?.code,
    sheetTitle: sheet?.title,
    itemCode: `MEAS-${pin.id}`,
    description: pin.label,
    category: pin.category || "أعمال متنوعة أخرى",
    dimensionType,
    location: sheet?.title || "",
    count: pin.type === "count" ? pin.calculatedValue : 1,
    length: pin.type === "length" ? pin.calculatedValue : undefined,
    quantity: pin.calculatedValue,
    unit: pin.unit,
    unitPrice: 0,
    totalPrice: 0,
    notes: pin.type === "angle" ? t("قياس زاوية مرجعي؛ لا يمثل كمية قابلة للتسعير بذاته.") : undefined,
    isVerified: false,
    reviewStatus: "needs_review",
    extractionSource: "manual_pin",
    sourceEvidence: t("قياس يدوي مرتبط بالمخطط: {0}", [pin.id]),
    sourceDetails: {
      entityType: "measurement_pin",
      measurementPinId: pin.id,
    },
    auditLog: [{
      timestamp: now,
      action: t("إنشاء بند من قياس المخطط"),
      newQty: pin.calculatedValue,
      status: "needs_review",
    }],
  };
}
