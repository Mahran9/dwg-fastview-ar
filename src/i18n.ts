// App language (Arabic, the default, or English).
import { EN } from "./i18n/en";

export type Lang = "ar" | "en";
const KEY = "dwg-lang";

function readLang(): Lang {
  try {
    if (typeof window !== "undefined" && window.localStorage?.getItem(KEY) === "en") return "en";
  } catch { /* private mode / node */ }
  return "ar";
}

let lang: Lang = readLang();

export function getLang(): Lang { return lang; }
export const isEn = () => lang === "en";
export const dir = () => (lang === "en" ? "ltr" : "rtl");

export function setLangForTests(l: Lang) { lang = l; }

export function applyLang() {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("lang", lang);
  document.documentElement.setAttribute("dir", dir());
}

export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  lang = l;
  applyLang();
  window.location.reload();
}

type Params = Record<string, string | number> | (string | number)[];

function fill(s: string, params?: Params): string {
  if (!params) return s;
  const p = params as Record<string, string | number>;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m));
}

const PLURALS = new Set("items times elements sheets lines columns marks frames files dimensions footings bays bars points phases openings matches layers characters bolts warnings units texts sets rows projects plates parts pages numbers notes necks errors entries entities corners copies areas tables rods sections members days labels beams symbols shapes paths blocks values steps rooms doors windows".split(" "));
const singular = (w: string) => (/ies$/.test(w) ? w.slice(0, -3) + "y" : /(ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : w.slice(0, -1));

function fillEn(s: string, params?: Params): string {
  if (!params) return s;
  const p = params as Record<string, string | number>;
  return s.replace(/\{(\w+)\}(?: ([a-z]+)\b)?/g, (m, k: string, w?: string) => {
    if (!(k in p)) return m;
    const v = String(p[k]);
    if (!w) return v;
    return `${v} ${v === "1" && PLURALS.has(w) ? singular(w) : w}`;
  });
}

export function t(ar: string, params?: Params): string {
  if (lang === "en") {
    const en = EN[ar];
    if (en !== undefined) return fillEn(en, params);
  }
  return fill(ar, params);
}

const AR_LETTER = /[ء-ي]/;
const AR_LETTERS = /[ء-ي]/g;

type Template = { re: RegExp; names: string[]; en: string; probe: string; lit: number };
let TEMPLATES: Template[] | null = null;
function templates(): Template[] {
  if (TEMPLATES) return TEMPLATES;
  const out: Template[] = [];
  for (const [ar, en] of Object.entries(EN)) {
    if (!/\{\w+\}/.test(ar)) continue;
    const chunks = ar.split(/\{\w+\}/);
    const lit = (chunks.join("").match(AR_LETTERS) || []).length;
    if (lit < 4) continue;
    const names = [...ar.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const body = chunks.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([\\s\\S]*?)");
    const probe = chunks.reduce((a, c) => (c.trim().length > a.length ? c.trim() : a), "");
    out.push({ re: new RegExp(`^${body}$`), names, en, probe, lit });
  }
  out.sort((a, b) => b.lit - a.lit);
  TEMPLATES = out;
  return out;
}

const fromStored = new Map<string, string>();
function enOfSentence(value: string, depth: number): string {
  const cached = fromStored.get(value);
  if (cached !== undefined) return cached;
  let res = value;
  for (const tp of templates()) {
    if (tp.probe && !value.includes(tp.probe)) continue;
    const m = tp.re.exec(value);
    if (!m) continue;
    const p: Record<string, string> = {};
    tp.names.forEach((n, i) => { p[n] = enOf(m[i + 1], depth + 1); });
    res = fillEn(tp.en, p);
    break;
  }
  if (res === value && depth < 2) {
    for (const [sep, out] of [["؛ ", "; "], [" · ", " · "], [" — ", " — "]] as const) {
      if (!value.includes(sep)) continue;
      const parts = value.split(sep).map((x) => enOf(x, depth + 1));
      const joined = parts.join(out);
      if (joined !== value.split(sep).join(out)) { res = joined; break; }
    }
  }
  if (fromStored.size > 5000) fromStored.clear();
  fromStored.set(value, res);
  return res;
}

function enOf(value: string, depth = 0): string {
  const hit = EN[value];
  if (hit !== undefined) return hit;
  const m = /^(\s*\d{1,3}\s*[.\-)]\s*)(.+)$/.exec(value);
  if (m && EN[m[2].trim()] !== undefined) return m[1] + EN[m[2].trim()];
  if (depth > 2 || !AR_LETTER.test(value)) return value;
  return enOfSentence(value, depth);
}

export function td(value: string | undefined | null): string {
  if (value == null) return "";
  if (lang !== "en") return value;
  return enOf(value);
}

export function inLang(docLang: Lang, value: string | undefined | null): string {
  if (value == null) return "";
  return docLang === "en" ? enOf(value) : value;
}

export const dateLocale = () => (lang === "en" ? "en-GB" : "ar-SA-u-nu-latn");
