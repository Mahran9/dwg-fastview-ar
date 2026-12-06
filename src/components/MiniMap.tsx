import React, { useRef, useEffect, useState } from "react";
import { Maximize2, Minimize2, Expand } from "lucide-react";
import { t as tr, dir } from "../i18n";

interface MiniMapProps {
  /** Current viewport transform */
  zoom: number;
  pan: { x: number; y: number };
  rot: number;
  /** Stage dimensions */
  stageW: number;
  stageH: number;
  /** Container size */
  containerW: number;
  containerH: number;
  /** Canvas/image to render minimap from */
  dxfCanvas?: HTMLCanvasElement | null;
  imageUrl?: string | null;
  /** Dark mode */
  dark?: boolean;
  /** Callback when user clicks/drags on minimap */
  onNavigate?: (pan: { x: number; y: number }) => void;
  /** Position */
  position?: "top-right" | "top-left" | "bottom-right" | "bottom-left";
  /** Initially collapsed */
  collapsed?: boolean;
}

const MINIMAP_SIZE = 180;
const MINIMAP_COLLAPSED = 40;

export const MiniMap: React.FC<MiniMapProps> = ({
  zoom,
  pan,
  rot,
  stageW,
  stageH,
  containerW,
  containerH,
  dxfCanvas,
  imageUrl,
  dark = false,
  onNavigate,
  position = "bottom-right",
  collapsed: initiallyCollapsed = false,
}) => {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [hover, setHover] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const isDraggingRef = useRef(false);

  // Load image for minimap
  useEffect(() => {
    if (imageUrl && !imgRef.current) {
      imgRef.current = new Image();
      imgRef.current.src = imageUrl;
      imgRef.current.crossOrigin = "anonymous";
    }
  }, [imageUrl]);

  // Render minimap
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = collapsed ? MINIMAP_COLLAPSED : MINIMAP_SIZE;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = dark ? "#131314" : "#ffffff";
    ctx.fillRect(0, 0, size, size);

    if (collapsed) return;

    // Draw source (DXF canvas or image)
    const source = dxfCanvas || imgRef.current;
    if (source) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(source, 0, 0, size, size);
      ctx.restore();
    }

    // Draw viewport rectangle
    const viewportW = size / zoom;
    const viewportH = size / zoom;
    const viewportX = (-pan.x / containerW) * size;
    const viewportY = (-pan.y / containerH) * size;

    ctx.strokeStyle = "#8AB4F8";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 2]);
    ctx.strokeRect(viewportX, viewportY, viewportW, viewportH);
    ctx.setLineDash([]);

    // Fill viewport
    ctx.fillStyle = "rgba(138, 180, 248, 0.15)";
    ctx.fillRect(viewportX, viewportY, viewportW, viewportH);

    // North indicator (if rotated)
    if (rot !== 0) {
      ctx.save();
      ctx.translate(size - 20, 20);
      ctx.rotate((rot * Math.PI) / 2);
      ctx.fillStyle = "#8AB4F8";
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(6, 2);
      ctx.lineTo(-6, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }, [collapsed, zoom, pan, rot, stageW, stageH, containerW, containerH, dxfCanvas, imageUrl, dark]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (collapsed) return;
    isDraggingRef.current = true;
    handleMouseMove(e);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingRef.current || collapsed || !onNavigate) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const size = MINIMAP_SIZE;
    const newPanX = -(x / size) * containerW + containerW / 2 / zoom;
    const newPanY = -(y / size) * containerH + containerH / 2 / zoom;
    onNavigate({ x: newPanX, y: newPanY });
  };

  const handleMouseUp = () => {
    isDraggingRef.current = false;
  };

  const handleMouseLeave = () => {
    isDraggingRef.current = false;
  };

  if (collapsed) {
    return (
      <div
        className={`fixed z-30 transition-all duration-200 ${
          position.includes("right") ? "right-2" : "left-2"
        } ${position.includes("bottom") ? "bottom-2" : "top-2"}`}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => { setHover(false); if (!collapsed) setCollapsed(true); }}
      >
        <button
          onClick={() => setCollapsed(false)}
          className="btn btn-icon p-1 rounded-full shadow-lg"
          style={{ width: MINIMAP_COLLAPSED, height: MINIMAP_COLLAPSED }}
          aria-label={tr("فتح الخريطة المصغرة")}
          title={tr("خريطة مصغرة")}
        >
          <Expand className="w-5 h-5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`fixed z-30 transition-all duration-200 ${
        position.includes("right") ? "right-2" : "left-2"
      } ${position.includes("bottom") ? "bottom-2" : "top-2"}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setCollapsed(true); }}
    >
      <div
        className="rounded-lg overflow-hidden shadow-xl border border-border-subtle"
        style={{
          background: dark ? "var(--surface-panel)" : "var(--surface)",
          width: MINIMAP_SIZE,
          height: MINIMAP_SIZE,
        }}
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          onTouchStart={handleMouseDown}
          onTouchMove={handleMouseMove}
          onTouchEnd={handleMouseUp}
          style={{ cursor: "crosshair", touchAction: "none" }}
        />
        <div className="absolute top-1 right-1 flex gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); setCollapsed(true); }}
            className="btn btn-icon btn-ghost p-1 rounded-full"
            aria-label={tr("طي الخريطة المصغرة")}
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onNavigate?.({ x: 0, y: 0 }); }}
            className="btn btn-icon btn-ghost p-1 rounded-full"
            aria-label={tr("ملاءمة العرض")}
            title={tr("ملاءمة العرض")}
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
        <div className="absolute bottom-1 left-1 right-1 text-center text-[10px] font-medium text-text-muted px-1">
          {tr("خريطة مصغرة")}
        </div>
      </div>
    </div>
  );
};