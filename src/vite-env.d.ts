declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
  const workerUrl: string;
  export default workerUrl;
}

declare module "fontkit" { export function create(buffer:Uint8Array):unknown; }
declare module "*.ttf?url" { const url:string; export default url; }
