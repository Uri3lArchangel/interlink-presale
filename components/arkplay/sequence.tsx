"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_IN_FLIGHT, nearbyFrames } from "./sequence-frames";

/**
 * Scroll-driven 3D view: a pinned stage that scrubs through frames of the ArkPlay render as you scroll,
 * so the console turns (or comes apart) under your thumb. Frames load lazily, nearest-first.
 * With reduced motion, it shows a single still frame and no scrubbing.
 */
export function ScrollSequence({
  dir,
  count,
  lengthVh = 300,
  still,
  label,
  fit = "contain",
  zoom = 1,
  children,
}: {
  dir: string; // e.g. "/media/arkplay-seq/turn"
  count: number;
  lengthVh?: number; // how much scrolling the sequence takes
  still?: number; // frame shown with reduced motion (1-based)
  label: string;
  fit?: "contain" | "cover";
  zoom?: number; // extra scale on top of the fit, e.g. 0.8 to leave room for text
  children?: (progress: number) => React.ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const region = wrap.current;
    const stage = canvas.current;
    const ctx = stage?.getContext("2d");
    if (!region || !stage || !ctx || count < 1) return;

    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const loaded = new Map<number, HTMLImageElement>();
    const loading = new Map<number, HTMLImageElement>();
    const failed = new Set<number>();
    let active = false;
    let disposed = false;
    let raf = 0;
    let wanted = 0;

    const draw = () => {
      let frame: HTMLImageElement | undefined;
      let distance = Infinity;
      for (const [index, image] of loaded) {
        const next = Math.abs(index - wanted);
        if (next < distance) {
          frame = image;
          distance = next;
        }
      }
      if (!frame || !stage.width || !stage.height) return;
      const w = stage.width;
      const h = stage.height;
      const contain = Math.min(w / frame.naturalWidth, h / frame.naturalHeight);
      const cover = Math.max(w / frame.naturalWidth, h / frame.naturalHeight);
      const portrait = w < h;
      const scale = fit === "cover" && !portrait ? cover : Math.min(cover, contain * (portrait ? 1.5 : 1));
      const dw = frame.naturalWidth * scale * zoom;
      const dh = frame.naturalHeight * scale * zoom;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(frame, (w - dw) / 2, (h - dh) / 2, dw, dh);
    };

    const refresh = () => {
      const visible = query.matches || !active ? [wanted] : nearbyFrames(wanted, count);
      const keep = new Set(visible);
      // Preserve the last loaded frame until a nearer one is available, so a rapid
      // scroll or a resize does not flash an empty canvas.
      let fallback: number | undefined;
      if (!visible.some((index) => loaded.has(index))) {
        for (const index of loaded.keys()) {
          if (fallback === undefined || Math.abs(index - wanted) < Math.abs(fallback - wanted)) {
            fallback = index;
          }
        }
      }
      for (const index of loaded.keys()) {
        if (!keep.has(index) && index !== fallback) loaded.delete(index);
      }
      for (const index of visible) {
        if (loading.size >= MAX_IN_FLIGHT) break;
        if (loaded.has(index) || loading.has(index) || failed.has(index)) continue;
        const img = new Image();
        img.decoding = "async";
        loading.set(index, img);
        const complete = (ok: boolean) => {
          if (disposed) return;
          loading.delete(index);
          if (ok && img.naturalWidth) loaded.set(index, img);
          else failed.add(index);
          draw();
          refresh();
        };
        img.onload = () => complete(true);
        img.onerror = () => complete(false);
        img.src = `${dir}/${String(index + 1).padStart(3, "0")}.jpg`;
      }
    };

    const update = () => {
      const prefersStill = query.matches;
      const total = region.offsetHeight - window.innerHeight;
      const p = prefersStill
        ? (count === 1 ? 0 : Math.min(count - 1, Math.max(0, (still ?? count) - 1)) / (count - 1))
        : Math.min(1, Math.max(0, -region.getBoundingClientRect().top / Math.max(1, total)));
      wanted = Math.round(p * (count - 1));
      setProgress(p);
      draw();
      refresh();
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    const onPreference = () => {
      setReduced(query.matches);
      onScroll();
    };
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(stage.clientWidth * dpr);
      const height = Math.round(stage.clientHeight * dpr);
      if (stage.width !== width || stage.height !== height) {
        stage.width = width;
        stage.height = height;
      }
      update();
    };

    const intersection = new IntersectionObserver(
      (entries) => {
        active = entries.some((entry) => entry.isIntersecting);
        if (active) update();
      },
      { rootMargin: "75% 0px" },
    );
    intersection.observe(region);
    const resize = new ResizeObserver(size);
    resize.observe(stage);
    onPreference();
    size();
    query.addEventListener("change", onPreference);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      disposed = true;
      intersection.disconnect();
      resize.disconnect();
      cancelAnimationFrame(raf);
      query.removeEventListener("change", onPreference);
      window.removeEventListener("scroll", onScroll);
      for (const img of loading.values()) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [dir, count, still, fit, zoom]);

  return (
    <div ref={wrap} className="seq" style={{ height: reduced ? "100vh" : `${lengthVh}vh` }}>
      <div className="seq-stage">
        <canvas ref={canvas} className="seq-canvas" role="img" aria-label={label} />
        {children?.(progress)}
      </div>
    </div>
  );
}

/** 0 → 1 as progress moves from a to b, clamped. Handy for fading overlays in and out. */
export const ramp = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
