import {
  applyLang,
  dateLocale,
  dir,
  getLang,
  inLang,
  isEn,
  setLang,
  t as translate,
  td as translateData,
} from "../i18n";

type Params = Record<string, string | number> | (string | number)[];

export { applyLang, dateLocale, dir, getLang, inLang, isEn, setLang };

export const t = (key: string, params?: Params) => translate(key, params);
export const tr = t;
export const td = (value: string | null | undefined, english?: string) =>
  isEn() && english ? english : translateData(value);
export const arNumLocale = () => "en-US";

export default t;
