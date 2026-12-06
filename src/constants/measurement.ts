import { t as tr } from "../i18n";

export type MeasurementType = "length" | "area" | "count" | "angle" | "radius" | "point";

export function typeLabel(type: MeasurementType): string {
  return ({
    length: tr("مسافة"),
    area: tr("مساحة"),
    count: tr("عدّ"),
    angle: tr("زاوية"),
    radius: tr("نصف قطر"),
    point: tr("إحداثيات"),
  })[type];
}