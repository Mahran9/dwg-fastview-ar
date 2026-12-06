import { t as tr } from "../i18n";

export const TYPE_LABEL = {
  length: tr("مسافة"),
  area: tr("مساحة"),
  count: tr("عدّ"),
  angle: tr("زاوية"),
  radius: tr("نصف قطر"),
  point: tr("إحداثيات"),
} as const;

export type MeasurementType = keyof typeof TYPE_LABEL;