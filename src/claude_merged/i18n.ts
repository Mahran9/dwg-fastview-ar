import * as e from "./i18n/en";
const d: any = (e as any).en || (e as any).default || e || {};
export const isEn = () => false;
export const dir = () => "rtl";
export const inLang = (lang: string) => lang === "ar";
export const t = (k: string, p?: Record<string, any>) => { let s = String(d[k] ?? k); if (p) { for (const [pk, pv] of Object.entries(p)) s = s.replace(new RegExp(`\\{${pk}\\}`, "g"), String(pv)); } return s; };
export const td = (ar: string, en?: string) => (isEn() && en ? en : ar);
export const tr = t;
export default t;