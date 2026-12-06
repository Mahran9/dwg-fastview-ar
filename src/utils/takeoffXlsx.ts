import { buildXlsx, type CellInput, type CellStyle, type SheetSpec } from "../claude_merged/utils/xlsxWriter";
import type { BlueprintSheet, TakeoffItem } from "../types";
import type { EngineeringAuditFinding } from "../agents";
import { t, dir, td, reviewStatusLabel } from "../i18n";

const headerStyle: CellStyle = {
  bold: true,
  color: "FFFFFF",
  fill: "0F766E",
  align: "center",
  wrap: true,
  border: true,
};

const numberStyle: CellStyle = { numFmt: "#,##0.00", align: "right" };

function safeFilePart(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").trim() || "project";
}

export function downloadTakeoffXlsx(
  sheet: BlueprintSheet,
  items: TakeoffItem[],
  findings: EngineeringAuditFinding[],
): string {
  if (!items.length) throw new Error(t("لا توجد بنود حصر لتصديرها."));

  const headers = [
    t("رمز البند"),
    t("الوصف"),
    t("التصنيف"),
    t("الموقع"),
    t("الكمية"),
    t("الوحدة"),
    t("سعر الوحدة"),
    t("الإجمالي"),
    t("حالة المراجعة"),
    t("مصدر القياس"),
  ];
  const rows: CellInput[][] = [headers.map((value) => ({ v: value, s: headerStyle }))];
  items.forEach((item, index) => {
    const rowNumber = index + 2;
    rows.push([
      item.itemCode,
      td(item.description),
      td(item.category),
      td(item.location),
      { v: item.quantity, s: numberStyle },
      td(item.unit),
      { v: item.unitPrice, s: numberStyle },
      { v: item.totalPrice, f: `E${rowNumber}*G${rowNumber}`, s: numberStyle },
      reviewStatusLabel(item.reviewStatus || "draft"),
      item.sourceEvidence || item.sourceDetails?.layer || "",
    ]);
  });

  const dataEndRow = items.length + 1;
  const lastDataIndex = items.length;
  const totalRow: CellInput[] = [
    "",
    { v: t("الإجمالي"), s: { bold: true, fill: "CCFBF1", border: true } },
    "",
    "",
    "",
    "",
    "",
    {
      v: items.reduce((sum, item) => sum + item.totalPrice, 0),
      f: `SUM(H2:H${dataEndRow})`,
      s: { ...numberStyle, bold: true, fill: "CCFBF1", border: true },
    },
    "",
    "",
  ];
  rows.push(totalRow);

  const summaryRows: CellInput[][] = [
    [t("البيان"), t("القيمة")].map((value) => ({ v: value, s: headerStyle })),
    [t("المخطط"), td(sheet.title)],
    [t("رمز المخطط"), sheet.code],
    [t("اسم الملف"), sheet.fileName],
    [t("نوع الملف"), sheet.fileType.toUpperCase()],
    [t("عدد البنود المصدّرة"), items.length],
    [t("تاريخ التصدير"), new Date().toLocaleDateString("en-CA")],
  ];

  const auditRows: CellInput[][] = [
    [t("الخطورة"), t("ملاحظة التدقيق")].map((value) => ({ v: value, s: headerStyle })),
    ...(findings.length
      ? findings.map((finding) => [t(finding.severity), finding.message] as CellInput[])
      : [[t("info"), t("لا توجد ملاحظات تدقيق مسجلة.")]]),
  ];

  const sheets: SheetSpec[] = [
    {
      name: t("جدول الكميات"),
      rows,
      colWidths: [20, 42, 30, 26, 14, 14, 16, 16, 20, 48],
      rtl: dir() === "rtl",
      freezeRows: 1,
      filter: { headerRow: 0, lastRow: lastDataIndex },
      landscape: true,
    },
    {
      name: t("بيانات التصدير"),
      rows: summaryRows,
      colWidths: [28, 54],
      rtl: dir() === "rtl",
      freezeRows: 1,
    },
    {
      name: t("التدقيق"),
      rows: auditRows,
      colWidths: [18, 88],
      rtl: dir() === "rtl",
      freezeRows: 1,
      filter: { headerRow: 0, lastRow: auditRows.length - 1 },
      landscape: true,
    },
  ];

  const bytes = buildXlsx(sheets);
  const blob = new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `BOQ-${safeFilePart(sheet.code)}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return link.download;
}
