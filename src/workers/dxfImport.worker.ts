import { decodeDxfBuffer, sniffDxfKind } from "../claude_merged/utils/dxfDecode";
import { setLang, type Lang } from "../i18n";
import { checkDxfSize, DxfImportError } from "../utils/cad/dxfImportPolicy";
import { parseDxfContent } from "../utils/dxfParser";

self.onmessage = (event: MessageEvent<{ buffer?: ArrayBuffer; language?: Lang }>) => {
  const { buffer, language } = event.data ?? {};
  if (!(buffer instanceof ArrayBuffer) || (language !== "ar" && language !== "en")) {
    self.postMessage({ ok: false, code: "worker" });
    return;
  }
  try {
    checkDxfSize(buffer.byteLength);
    const bytes = new Uint8Array(buffer);
    const kind = sniffDxfKind(bytes);
    if (kind === "binary" || kind === "dwg") throw new DxfImportError(kind);
    setLang(language);
    const { text, encoding } = decodeDxfBuffer(bytes);
    const result = parseDxfContent(text.replace(/\r(?!\n)/g, "\n"));
    result.sourceEncoding = encoding;
    self.postMessage({ ok: true, result });
  } catch (error) {
    self.postMessage({ ok: false, code: error instanceof DxfImportError ? error.code : "format" });
  }
};
