export interface CanvasTextRun {
  text: string;
  x: number;
  y: number;
  matrix: DOMMatrix;
  direction: CanvasDirection;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  font: string;
  color: string;
  opacity: number;
  bounds: { left: number; top: number; right: number; bottom: number };
}

export function drawCanvasText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  collect?: (run: CanvasTextRun) => void,
) {
  if (!collect) {
    ctx.fillText(text, x, y);
    return;
  }
  const matrix = ctx.getTransform();
  const measured = ctx.measureText(text);
  const left = x - measured.actualBoundingBoxLeft, right = x + measured.actualBoundingBoxRight;
  const top = y - measured.actualBoundingBoxAscent, bottom = y + measured.actualBoundingBoxDescent;
  const corners = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) =>
    matrix.transformPoint({ x, y }));
  collect({
    text, x, y, matrix, direction: ctx.direction, align: ctx.textAlign,
    baseline: ctx.textBaseline, font: ctx.font, opacity: ctx.globalAlpha,
    color: typeof ctx.fillStyle === "string" ? ctx.fillStyle : "#000",
    bounds: {
      left: Math.min(...corners.map((p) => p.x)), top: Math.min(...corners.map((p) => p.y)),
      right: Math.max(...corners.map((p) => p.x)), bottom: Math.max(...corners.map((p) => p.y)),
    },
  });
}
