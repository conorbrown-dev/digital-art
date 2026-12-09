import { useEffect, useRef } from 'react';
import { editor } from '../core/editor';
import { traceGrid } from '../core/grid';
import { useApp } from '../core/store';
import { TOOLS } from '../tools';
import { frameImage } from '../pixel/anim';
import type { PointerInfo } from '../tools/types';
import { setCursorPos } from './status';

const tintCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();
/** A frame image recoloured for the onion skin (cached per image and colour). */
function tintedFrame(img: HTMLCanvasElement, color: string) {
  let m = tintCache.get(img);
  if (!m) tintCache.set(img, (m = new Map()));
  let c = m.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    x.globalAlpha = 0.55;
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    m.set(color, c);
  }
  return c;
}

let onionBuf: HTMLCanvasElement | null = null;
function onionCanvas(w: number, h: number) {
  if (!onionBuf) onionBuf = document.createElement('canvas');
  if (onionBuf.width !== w || onionBuf.height !== h) {
    onionBuf.width = w;
    onionBuf.height = h;
  }
  return onionBuf;
}

let checker: CanvasPattern | null = null;
function checkerPattern(ctx: CanvasRenderingContext2D) {
  if (checker) return checker;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 16, 16);
  x.fillStyle = '#d9d9de';
  x.fillRect(0, 0, 8, 8);
  x.fillRect(8, 8, 8, 8);
  checker = ctx.createPattern(c, 'repeat');
  return checker!;
}

export function Viewport() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tool = useApp((s) => s.tool);
  const activeDocId = useApp((s) => s.activeDocId);

  useEffect(() => {
    const el = wrap.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let dpr = window.devicePixelRatio || 1;
    let hover: { sx: number; sy: number } | null = null;
    let pressed = false;
    let pan: { sx: number; sy: number; px: number; py: number } | null = null;
    let space = false;
    let antsPhase = 0;
    let lastDown = { t: 0, x: 0, y: 0 };
    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; zoom: number; cx: number; cy: number; panX: number; panY: number } | null = null;

    const resize = () => {
      const r = el.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      const first = editor.viewportSize.w === 800 && editor.viewportSize.h === 600;
      editor.viewportSize = { w: r.width, h: r.height };
      if (first) editor.fitToScreen();
      draw();
    };

    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = getComputedStyle(el).getPropertyValue('--canvas-bg') || '#16161a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const doc = editor.doc;
      if (!doc) return;
      const v = doc.view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = doc.width * v.zoom;
      const h = doc.height * v.zoom;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = checkerPattern(ctx);
      ctx.fillRect(v.panX, v.panY, w, h);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(v.panX, v.panY, w, h);
      ctx.clip();
      ctx.fillStyle = checkerPattern(ctx);
      ctx.fillRect(v.panX, v.panY, w, h);
      ctx.imageSmoothingEnabled = !doc.pixelArt && v.zoom < 2;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(editor.getComposite(doc), v.panX, v.panY, w, h);
      // Onion skin: neighbouring frames, faded (and tinted red before, blue after).
      const app = useApp.getState();
      const onion = app.opts.onion;
      if (onion.on && !app.playing && doc.frames.length > 1) {
        const layerId = onion.layerOnly ? doc.activeId : undefined;
        const draws: { i: number; d: number }[] = [];
        for (let d = onion.before; d >= 1; d--) draws.push({ i: doc.frameIndex - d, d: -d });
        for (let d = onion.after; d >= 1; d--) draws.push({ i: doc.frameIndex + d, d });
        const ov = onionCanvas(doc.width, doc.height);
        const ox = ov.getContext('2d')!;
        ox.clearRect(0, 0, ov.width, ov.height);
        for (const { i, d } of draws) {
          if (i < 0 || i >= doc.frames.length) continue;
          const img = frameImage(doc, i, layerId, true);
          ox.globalAlpha = onion.opacity / Math.abs(d);
          ox.drawImage(onion.tint ? tintedFrame(img, d < 0 ? '#ff4d4d' : '#4d8bff') : img, 0, 0);
        }
        // Keep the ghosts behind this frame's own drawing, so its real colours stay readable.
        ox.globalAlpha = 1;
        ox.globalCompositeOperation = 'destination-out';
        ox.drawImage(frameImage(doc, doc.frameIndex, layerId, true), 0, 0);
        ox.globalCompositeOperation = 'source-over';
        ctx.drawImage(ov, v.panX, v.panY, w, h);
      }
      // Pixel grid when zoomed far in.
      if (app.showPixelGrid && v.zoom >= 8) {
        const r = el.getBoundingClientRect();
        const x0 = Math.max(0, Math.floor(-v.panX / v.zoom));
        const y0 = Math.max(0, Math.floor(-v.panY / v.zoom));
        const x1 = Math.min(doc.width, Math.ceil((r.width - v.panX) / v.zoom));
        const y1 = Math.min(doc.height, Math.ceil((r.height - v.panY) / v.zoom));
        ctx.beginPath();
        for (let x = x0; x <= x1; x++) {
          const sx = Math.round(v.panX + x * v.zoom) + 0.5;
          ctx.moveTo(sx, v.panY + y0 * v.zoom);
          ctx.lineTo(sx, v.panY + y1 * v.zoom);
        }
        for (let y = y0; y <= y1; y++) {
          const sy = Math.round(v.panY + y * v.zoom) + 0.5;
          ctx.moveTo(v.panX + x0 * v.zoom, sy);
          ctx.lineTo(v.panX + x1 * v.zoom, sy);
        }
        ctx.strokeStyle = 'rgba(128,128,140,0.28)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // Grid overlay.
      const g = doc.grid;
      if (g.type !== 'none' && g.size * v.zoom >= 4) {
        ctx.save();
        ctx.translate(v.panX, v.panY);
        ctx.scale(v.zoom, v.zoom);
        ctx.strokeStyle = g.color;
        ctx.globalAlpha = g.opacity;
        ctx.lineWidth = Math.max(g.lineWidth, 1 / v.zoom);
        traceGrid(ctx, g, doc.width, doc.height);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      // Marching ants.
      const sel = doc.selection;
      if (sel && !editor.hideSelection) {
        const off = editor.selectionOffset ?? { x: 0, y: 0 };
        ctx.save();
        ctx.translate(v.panX + off.x * v.zoom, v.panY + off.y * v.zoom);
        ctx.scale(v.zoom, v.zoom);
        ctx.lineWidth = 1 / v.zoom;
        ctx.strokeStyle = '#000';
        ctx.stroke(sel.outline);
        ctx.setLineDash([4 / v.zoom, 4 / v.zoom]);
        ctx.lineDashOffset = -antsPhase / v.zoom;
        ctx.strokeStyle = '#fff';
        ctx.stroke(sel.outline);
        ctx.restore();
      }
      const t = TOOLS[useApp.getState().tool];
      ctx.save();
      t.overlay?.(ctx, v);
      ctx.restore();
      // Brush outline.
      const size = t.brushSize?.();
      if (hover && size && !pan && !space) {
        const r = Math.max(1, (size * v.zoom) / 2);
        ctx.save();
        ctx.beginPath();
        ctx.arc(hover.sx, hover.sy, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (r < 4) {
          ctx.beginPath();
          ctx.moveTo(hover.sx - 6, hover.sy);
          ctx.lineTo(hover.sx + 6, hover.sy);
          ctx.moveTo(hover.sx, hover.sy - 6);
          ctx.lineTo(hover.sx, hover.sy + 6);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    const unsub = editor.onRender(draw);
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const ants = window.setInterval(() => {
      if (editor.doc?.selection) {
        antsPhase = (antsPhase + 1) % 8;
        editor.invalidate(false);
      }
    }, 110);

    const info = (e: PointerEvent): PointerInfo => {
      const r = canvas.getBoundingClientRect();
      const doc = editor.doc!;
      const v = doc.view;
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      return {
        sx,
        sy,
        x: (sx - v.panX) / v.zoom,
        y: (sy - v.panY) / v.zoom,
        pressure: e.pressure,
        button: e.button === -1 ? (e.buttons & 2 ? 2 : 0) : e.button,
        shift: e.shiftKey,
        alt: e.altKey,
        ctrl: e.ctrlKey || e.metaKey,
        pointerType: e.pointerType,
        coalesced: coalesced.map((c) => ({ x: (c.clientX - r.left - v.panX) / v.zoom, y: (c.clientY - r.top - v.panY) / v.zoom, pressure: c.pressure })),
      };
    };

    const updateCursor = () => {
      const t = TOOLS[useApp.getState().tool];
      canvas.style.cursor = pan ? 'grabbing' : space ? 'grab' : t.cursor();
    };

    const startPinch = () => {
      const doc = editor.doc;
      if (!doc) return;
      const [a, b] = [...touches.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: doc.view.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, panX: doc.view.panX, panY: doc.view.panY };
    };

    const onDown = (e: PointerEvent) => {
      const doc = editor.doc;
      if (!doc) return;
      canvas.focus();
      const r = canvas.getBoundingClientRect();
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        if (touches.size === 2) {
          // Second finger: cancel whatever the first finger started and pinch instead.
          if (pressed) {
            editor.cancelLive();
            pressed = false;
          }
          startPinch();
          return;
        }
      }
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 1 || space || (useApp.getState().tool === 'hand' && e.button === 0)) {
        pan = { sx: e.clientX, sy: e.clientY, px: doc.view.panX, py: doc.view.panY };
        updateCursor();
        return;
      }
      const p = info(e);
      const now = performance.now();
      p.doubleClick = now - lastDown.t < 350 && Math.hypot(p.sx - lastDown.x, p.sy - lastDown.y) < 6;
      lastDown = { t: now, x: p.sx, y: p.sy };
      pressed = true;
      TOOLS[useApp.getState().tool].down?.(p);
    };

    const onMove = (e: PointerEvent) => {
      const doc = editor.doc;
      if (!doc) return;
      const r = canvas.getBoundingClientRect();
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        if (pinch && touches.size >= 2) {
          const [a, b] = [...touches.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          const cx = (a.x + b.x) / 2;
          const cy = (a.y + b.y) / 2;
          const z = Math.min(64, Math.max(0.02, pinch.zoom * (dist / pinch.dist)));
          const dx = (pinch.cx - pinch.panX) / pinch.zoom;
          const dy = (pinch.cy - pinch.panY) / pinch.zoom;
          doc.view.zoom = z;
          doc.view.panX = cx - dx * z;
          doc.view.panY = cy - dy * z;
          editor.changed();
          return;
        }
      }
      if (pan) {
        doc.view.panX = pan.px + (e.clientX - pan.sx);
        doc.view.panY = pan.py + (e.clientY - pan.sy);
        editor.invalidate(false);
        return;
      }
      const p = info(e);
      hover = { sx: p.sx, sy: p.sy };
      setCursorPos(Math.floor(p.x), Math.floor(p.y));
      const t = TOOLS[useApp.getState().tool];
      if (pressed) t.move?.(p);
      else t.hover?.(p);
      editor.invalidate(false);
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        touches.delete(e.pointerId);
        if (pinch) {
          if (touches.size < 2) pinch = null;
          return;
        }
      }
      if (pan) {
        pan = null;
        updateCursor();
        editor.changed();
        return;
      }
      if (!pressed || !editor.doc) return;
      pressed = false;
      TOOLS[useApp.getState().tool].up?.(info(e));
    };

    const onLeave = () => {
      hover = null;
      editor.invalidate(false);
    };

    const onWheel = (e: WheelEvent) => {
      const doc = editor.doc;
      if (!doc) return;
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const f = Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.002));
        editor.setZoom(doc.view.zoom * f, { x: e.clientX - r.left, y: e.clientY - r.top });
      } else {
        doc.view.panX -= e.shiftKey ? e.deltaY : e.deltaX;
        doc.view.panY -= e.shiftKey ? 0 : e.deltaY;
        editor.changed();
      }
    };

    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === 'Space' && !space) {
        space = true;
        updateCursor();
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        space = false;
        updateCursor();
      }
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    const unsubTool = useApp.subscribe((s, prev) => {
      if (s.tool !== prev.tool) updateCursor();
    });
    updateCursor();

    return () => {
      unsub();
      unsubTool();
      ro.disconnect();
      clearInterval(ants);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    editor.invalidate();
  }, [tool, activeDocId]);

  return (
    <div className="viewport" ref={wrap}>
      <canvas ref={canvasRef} tabIndex={0} className="viewport-canvas" data-testid="viewport" />
    </div>
  );
}
