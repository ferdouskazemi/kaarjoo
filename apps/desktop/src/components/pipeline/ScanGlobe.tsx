import React, { useEffect, useMemo, useRef } from 'react';

/**
 * A slowly turning globe of light dots for the search animation (owner, 2026-12-05: "a globe with
 * animated points of light, so the person feels every source is really being checked"). Every
 * bright dot is real: the US colleges in the app's list at their own coordinates, and, as the
 * search runs, the employers a source really returned, each with a ripple and an arc from home.
 * The faint dots are only the sphere. Drawn on a canvas; still for reduced motion.
 */

export interface GlobeHit {
  key: string;
  lat: number;
  lon: number;
  /** When it lights (ms, performance.now()). */
  at: number;
}

const DEG = Math.PI / 180;
const RIPPLE_MS = 1700;
const ARC_MS = 1500;

/** Evenly spread points on a sphere (radians). */
function sphereDots(n: number): Float32Array {
  const out = new Float32Array(n * 2);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    out[i * 2] = Math.asin(y);
    out[i * 2 + 1] = ((i * golden) % (2 * Math.PI)) - Math.PI;
  }
  return out;
}

/** "#5b93ff" or "rgb(…)" with an alpha. */
function withAlpha(color: string, alpha: number): string {
  const c = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const v = parseInt(hex[1], 16);
    return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
  }
  const rgb = /rgba?\(([^)]+)\)/.exec(c);
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map((x) => x.trim());
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return c;
}

export const ScanGlobe: React.FC<{
  /** The colleges in the list (degrees). */
  colleges: ReadonlyArray<{ lat: number; lon: number }>;
  hits: GlobeHit[];
  home?: { lat: number; lon: number } | null;
  /** The search is running: the globe turns and a band of light sweeps over it. */
  active: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ colleges, hits, home, active, className, style }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const base = useMemo(() => sphereDots(5200), []);
  const points = useMemo(() => {
    const out = new Float32Array(colleges.length * 2);
    colleges.forEach((c, i) => {
      out[i * 2] = c.lat * DEG;
      out[i * 2 + 1] = c.lon * DEG;
    });
    return out;
  }, [colleges]);
  // The draw loop reads the latest props without restarting.
  const live = useRef({ hits, home, active });
  live.current = { hits, home, active };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return; // no canvas (tests): the text around it still tells everything
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let colors = { accent: '#5b93ff', success: '#3fc48f', text: '#eceef1', muted: '#8b94a0' };
    let colorsAt = -Infinity;
    let frame = 0;
    let stopped = false;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    };
    resize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const draw = (now: number) => {
      const c = ctx!;
      // Theme colours, read again now and then (light and dark themes).
      if (now - colorsAt > 1000) {
        const cs = getComputedStyle(canvas);
        colors = {
          accent: cs.getPropertyValue('--accent') || colors.accent,
          success: cs.getPropertyValue('--success') || colors.success,
          text: cs.getPropertyValue('--text') || colors.text,
          muted: cs.getPropertyValue('--muted') || colors.muted,
        };
        colorsAt = now;
      }
      const { hits: lit, home: homePlace, active: running } = live.current;
      const dpr = canvas.width / Math.max(1, canvas.clientWidth);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      // A close view: the globe is larger than the frame, its curved edge showing at the top, so
      // the United States (where every college in the list is) fills the picture.
      const R = Math.min(w, h) * 0.82;
      const cx = w / 2;
      const cy = h * 0.52;
      const t = reduced ? 0 : now - start;
      // Facing the United States, swaying gently east and west.
      const lon0 = (-97 + (reduced ? 0 : 8 * Math.sin(t * 0.00012))) * DEG;
      const lat0 = 37 * DEG;
      const sinLat0 = Math.sin(lat0);
      const cosLat0 = Math.cos(lat0);
      const project = (lat: number, lon: number) => {
        const cosLat = Math.cos(lat);
        const dl = lon - lon0;
        const depth = sinLat0 * Math.sin(lat) + cosLat0 * cosLat * Math.cos(dl);
        return { x: cx + R * cosLat * Math.sin(dl), y: cy - R * (cosLat0 * Math.sin(lat) - sinLat0 * cosLat * Math.cos(dl)), depth };
      };

      // The sphere and its glow.
      const glow = c.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.25);
      glow.addColorStop(0, withAlpha(colors.accent, 0.0));
      glow.addColorStop(0.75, withAlpha(colors.accent, running ? 0.16 : 0.08));
      glow.addColorStop(1, withAlpha(colors.accent, 0));
      c.fillStyle = glow;
      c.beginPath();
      c.arc(cx, cy, R * 1.25, 0, Math.PI * 2);
      c.fill();
      const body = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
      body.addColorStop(0, withAlpha(colors.accent, 0.1));
      body.addColorStop(1, withAlpha(colors.accent, 0.02));
      c.fillStyle = body;
      c.beginPath();
      c.arc(cx, cy, R, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = withAlpha(colors.accent, 0.25);
      c.lineWidth = 1;
      c.stroke();

      // Faint sphere dots.
      for (let i = 0; i < base.length; i += 2) {
        const p = project(base[i], base[i + 1]);
        if (p.depth <= 0) continue;
        c.fillStyle = withAlpha(colors.muted, 0.12 + 0.28 * p.depth);
        c.fillRect(p.x - 0.6, p.y - 0.6, 1.2, 1.2);
      }

      // The colleges in the list, brighter where the sweep passes (west to east over the country).
      const sweep = lon0 - 40 * DEG + ((t * 0.00007) % 1) * 80 * DEG;
      for (let i = 0; i < points.length; i += 2) {
        const p = project(points[i], points[i + 1]);
        if (p.depth <= 0) continue;
        let a = 0.3 + 0.4 * p.depth;
        let size = 1.6;
        if (running && !reduced) {
          const d = Math.abs(points[i + 1] - sweep);
          if (d < 3 * DEG) {
            const k = 1 - d / (3 * DEG);
            a = Math.min(1, a + 0.6 * k);
            size += 1.2 * k;
          }
        }
        c.fillStyle = withAlpha(colors.accent, a);
        c.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      }

      // Home, when the user saved it.
      const hp = homePlace ? project(homePlace.lat * DEG, homePlace.lon * DEG) : null;
      if (hp && hp.depth > 0) {
        c.strokeStyle = withAlpha(colors.text, 0.9);
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(hp.x, hp.y, 4, 0, Math.PI * 2);
        c.stroke();
      }

      // Employers a source returned: a ripple, an arc from home, then a steady light.
      let busy = false;
      for (const hit of lit) {
        const age = now - hit.at;
        if (age < 0) {
          busy = true;
          continue;
        }
        const p = project(hit.lat * DEG, hit.lon * DEG);
        if (p.depth <= 0) continue;
        if (!reduced && age < RIPPLE_MS) {
          busy = true;
          const k = age / RIPPLE_MS;
          c.strokeStyle = withAlpha(colors.success, 0.8 * (1 - k));
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(p.x, p.y, 3 + 14 * k, 0, Math.PI * 2);
          c.stroke();
        }
        if (!reduced && hp && hp.depth > 0 && age < ARC_MS) {
          busy = true;
          const k = age / ARC_MS;
          const mx = (hp.x + p.x) / 2;
          const my = (hp.y + p.y) / 2;
          // Lifted away from the centre, like a flight path.
          const lift = 1 + 0.25 * Math.min(1, Math.hypot(p.x - hp.x, p.y - hp.y) / R);
          const qx = cx + (mx - cx) * lift;
          const qy = cy + (my - cy) * lift - 10;
          c.strokeStyle = withAlpha(colors.success, 0.7 * (1 - k));
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(hp.x, hp.y);
          c.quadraticCurveTo(qx, qy, p.x, p.y);
          c.stroke();
        }
        c.fillStyle = withAlpha(colors.success, 0.55 + 0.45 * p.depth);
        c.beginPath();
        c.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
        c.fill();
      }

      if (!stopped && (running || busy) && !reduced) frame = requestAnimationFrame(draw);
      else looping = false;
    };

    let looping = false;
    const kick = () => {
      cancelAnimationFrame(frame);
      looping = true;
      frame = requestAnimationFrame(draw);
    };
    kick();
    // While idle (reduced motion, or the search finished), one frame now and then picks up new
    // dots and restarts the loop when a search starts again.
    const timer = window.setInterval(() => {
      if (!looping) kick();
    }, 400);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
      ro?.disconnect();
    };
  }, [base, points]);

  return <canvas ref={canvasRef} className={className} style={style} aria-hidden="true" />;
};
