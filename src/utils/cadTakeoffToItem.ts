import type { BlueprintSheet, ExtractedCadQuantity, TakeoffItem } from "../types";
import { t } from "../i18n";

export function cadQuantityToTakeoffItem(
  quantity: ExtractedCadQuantity,
  sheet: BlueprintSheet,
): TakeoffItem {
  const sourceKey = `${sheet.id}:${quantity.id}`;
  const now = new Date().toISOString();
  return {
    id: `takeoff-${sourceKey}`,
    sheetId: sheet.id,
    sheetCode: sheet.code,
    sheetTitle: sheet.title,
    itemCode: `${sheet.code}-${quantity.id.toUpperCase()}`,
    description: quantity.description || quantity.name,
    category: quantity.suggestedCategory,
    dimensionType: quantity.type,
    location: sheet.title,
    count: quantity.type === "count" ? quantity.value : quantity.count || 1,
    length: quantity.length,
    width: quantity.width,
    height: quantity.height,
    formula: quantity.formula,
    quantity: quantity.value,
    unit: quantity.unit,
    unitPrice: 0,
    totalPrice: 0,
    notes: t("اقتراح هندسي آلي؛ تحقق من التصنيف والوحدة والكمية قبل الاعتماد."),
    isVerified: false,
    reviewStatus: "needs_review",
    extractionSource: "cad_geometry",
    sourceEvidence: t("{0} — الطبقة {1} — {2}", [sheet.fileName, quantity.layer, quantity.formula]),
    reviewFlags: [t("يتطلب مراجعة هندسية قبل الاعتماد")],
    sourceDetails: {
      layer: quantity.layer,
      entityType: `cad_${quantity.type}`,
      sourceKey,
      marks: [quantity.id],
    },
    auditLog: [{
      timestamp: now,
      action: t("إنشاء مسودة حصر من هندسة DXF"),
      newQty: quantity.value,
      status: "needs_review",
    }],
  };
}
