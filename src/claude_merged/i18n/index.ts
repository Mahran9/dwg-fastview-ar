import * as e from "./en"; const d: any = (e as any).en || (e as any).default || e || {}; export const tr = (k: string) => String(d[k] ?? k); export default tr;
