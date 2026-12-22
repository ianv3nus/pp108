import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface ViewportFitFrameProps {
  /** Changes when the active hardware console or major layout mode switches. */
  layoutKey: string;
  children: React.ReactNode;
}

interface FitState {
  scale: number;
  width: number | null;
}

const DESKTOP_BREAKPOINT_PX = 1024;
const SKIP_OVERFLOW_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'SVG', 'PATH', 'CANVAS']);

function measureHorizontalOverflow(inner: HTMLElement, availW: number): number {
  let maxOverflow = Math.max(0, inner.scrollWidth - availW);

  const candidates = inner.querySelectorAll<HTMLElement>(
    '.case-chassis, .machine-faceplate, .grid, .flex, [class*="min-w-["]'
  );

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (SKIP_OVERFLOW_TAGS.has(el.tagName)) continue;
    if (el.clientWidth <= 0) continue;

    const delta = el.scrollWidth - el.clientWidth;
    if (delta <= 1) continue;

    // Ignore intentionally truncated single-line labels and internal scrollable trays.
    const cs = window.getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis') continue;
    if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') continue;
    if (cs.overflowX === 'visible') continue;

    if (delta > maxOverflow) {
      maxOverflow = delta;
    }
  }

  return maxOverflow;
}

/**
 * Fits each hardware portastudio console cleanly inside the desktop viewport
 * (>= 1024px) without horizontal or vertical page scrollbars, preserving exact
 * hardware proportions and keeping mobile/tablet tabbed layouts untouched.
 */
export const ViewportFitFrame: React.FC<ViewportFitFrameProps> = ({ layoutKey, children }) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const isMeasuringRef = useRef(false);
  const fitRef = useRef<FitState>({ scale: 1, width: null });
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const [, setVersion] = useState(0);

  const applyFitToDom = (inner: HTMLElement, next: FitState) => {
    if (next.scale < 1 && next.width !== null) {
      inner.style.width = `${next.width}px`;
      inner.style.minHeight = '';
      inner.style.transform = `scale(${next.scale})`;
      inner.style.transformOrigin = 'top center';
    } else {
      inner.style.width = '100%';
      inner.style.minHeight = '100%';
      inner.style.transform = '';
      inner.style.transformOrigin = '';
    }
  };

  const measure = () => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner || isMeasuringRef.current) return;

    if (typeof window === 'undefined' || window.innerWidth < DESKTOP_BREAKPOINT_PX) {
      const reset: FitState = { scale: 1, width: null };
      if (fitRef.current.scale !== 1 || fitRef.current.width !== null) {
        fitRef.current = reset;
        applyFitToDom(inner, reset);
        setVersion((v) => v + 1);
      } else {
        applyFitToDom(inner, reset);
      }
      return;
    }

    const availW = Math.floor(outer.clientWidth);
    const availH = Math.floor(outer.clientHeight);
    if (availW <= 0 || availH <= 0) {
      return;
    }

    isMeasuringRef.current = true;
    try {
      // Measure unscaled natural dimensions at the full available width.
      inner.style.transform = '';
      inner.style.transformOrigin = '';
      inner.style.minHeight = '';
      inner.style.width = `${availW}px`;

      const overflowX = measureHorizontalOverflow(inner, availW);
      const requiredW = Math.ceil(availW + overflowX);

      if (requiredW > availW) {
        inner.style.width = `${requiredW}px`;
      }

      const naturalH = Math.ceil(Math.max(inner.offsetHeight, inner.scrollHeight));
      const safeAvailW = Math.max(1, availW);
      const safeAvailH = Math.max(1, availH);

      const scaleW = safeAvailW / Math.max(1, requiredW);
      const scaleH = safeAvailH / Math.max(1, naturalH);
      let chosenW = requiredW;
      let rawScale = Math.min(1, scaleW, scaleH);

      // When height is the bottleneck at desktop (e.g. 1280x720), widen layout up to
      // 1.38x so flexible grids/rows spread horizontally and fill the screen width.
      if (rawScale < 0.99 && scaleH < scaleW) {
        const targetW = Math.min(
          Math.ceil(safeAvailW / Math.max(0.62, scaleH)),
          Math.round(safeAvailW * 1.38)
        );
        if (targetW > requiredW) {
          inner.style.width = `${targetW}px`;
          const widerH = Math.ceil(Math.max(inner.offsetHeight, inner.scrollHeight));
          const widerScale = Math.min(1, safeAvailW / targetW, safeAvailH / Math.max(1, widerH));
          if (targetW * widerScale > chosenW * rawScale + 8 && widerScale >= rawScale - 0.04) {
            chosenW = targetW;
            rawScale = widerScale;
          } else {
            inner.style.width = `${requiredW}px`;
          }
        }
      }

      const nextScale = rawScale >= 0.992 ? 1 : Math.max(0.35, Number(rawScale.toFixed(4)));
      const next: FitState =
        nextScale < 1 ? { scale: nextScale, width: chosenW } : { scale: 1, width: null };

      const prev = fitRef.current;
      fitRef.current = next;
      applyFitToDom(inner, next);

      lastSizeRef.current = {
        w: Math.round(inner.scrollWidth),
        h: Math.round(inner.offsetHeight),
      };

      if (Math.abs(prev.scale - next.scale) > 0.002 || prev.width !== next.width) {
        setVersion((v) => v + 1);
      }
    } finally {
      isMeasuringRef.current = false;
    }
  };

  const scheduleMeasure = () => {
    if (typeof window === 'undefined') return;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      measure();
    });
  };

  useLayoutEffect(() => {
    measure();
    // Follow-up pass after lazy chunks, web fonts, or nested panels finish settling.
    scheduleMeasure();
  }, [layoutKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleResize = () => scheduleMeasure();
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        if (isMeasuringRef.current) return;
        const inner = innerRef.current;
        const outer = outerRef.current;
        if (!inner || !outer) return;

        let shouldMeasure = false;
        for (const entry of entries) {
          if (entry.target === outer) {
            shouldMeasure = true;
            break;
          }
          if (entry.target === inner) {
            const h = Math.round(inner.offsetHeight);
            const w = Math.round(inner.scrollWidth);
            if (Math.abs(h - lastSizeRef.current.h) > 2 || Math.abs(w - lastSizeRef.current.w) > 2) {
              shouldMeasure = true;
              break;
            }
          }
        }
        if (shouldMeasure) {
          scheduleMeasure();
        }
      });

      if (outerRef.current) observer.observe(outerRef.current);
      if (innerRef.current) observer.observe(innerRef.current);
    }

    // Re-measure once fonts finish loading (metric shifts can change console height).
    const fonts = document.fonts;
    let fontsCancelled = false;
    if (fonts?.ready) {
      fonts.ready.then(() => {
        if (!fontsCancelled) scheduleMeasure();
      });
    }

    return () => {
      fontsCancelled = true;
      window.removeEventListener('resize', handleResize);
      if (observer) observer.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={outerRef}
      data-testid="viewport-fit-frame"
      data-fit-scale={fitRef.current.scale.toFixed(4)}
      className="flex-1 w-full h-full min-w-0 min-h-0 overflow-hidden flex items-start justify-center"
    >
      <div
        ref={innerRef}
        className="w-full flex flex-col shrink-0"
      >
        {children}
      </div>
    </div>
  );
};
