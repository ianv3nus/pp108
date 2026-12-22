import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  InlineNumericValue,
  parseBasicNumericInput,
} from './InlineNumericValue';
import { useUiDragCoalesce } from './UiDragCoalesceContext';

export type KnobCapColor =
  | 'silver'
  | 'blue'
  | 'navy'
  | 'dark-blue'
  | 'red'
  | 'ivory'
  | 'amber'
  | 'dark-orange'
  | 'grey'
  | 'light-grey'
  | 'green'
  | 'dark';

export interface RotaryKnobVisualStyle {
  ringBg?: string;
  ringBorder?: string;
  capBg?: string;
  capBorder?: string;
  capShape?: 'round' | 'fluted' | 'chickenhead' | 'skirted' | 'metal' | 'bakelite';
  pointerColor?: string;
  pointerWidth?: number;
  tickColor?: string;
  tickActiveColor?: string;
  labelColor?: string;
  valueColor?: string;
  valueBg?: string;
  valueBorder?: string;
  focusRingColor?: string;
  hardwareClass?: boolean;
}

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  capColor?: KnobCapColor;
  pointerColor?: string;
  tickColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'xl';
  centerDetent?: boolean;
  darkPanel?: boolean;
  disabled?: boolean;
  formatValue?: (val: number) => string;
  formatEditValue?: (val: number) => string;
  parseValue?: (raw: string) => number | null;
  onChange: (value: number) => void;
  onTouchChange?: (touched: boolean) => void;
  ariaLabel?: string;
  dataTestId?: string;
  valueTestId?: string;
  valueDisplayMode?: 'hover' | 'always';
  stepped?: boolean;
  stepCount?: number;
  visualStyle?: RotaryKnobVisualStyle;
  hideLabel?: boolean;
}

const CAP_VAR_BG: Record<KnobCapColor, string> = {
  silver: 'var(--case-cap-silver)',
  blue: 'var(--case-cap-blue)',
  navy: 'var(--case-cap-navy)',
  'dark-blue': 'var(--case-cap-dark-blue)',
  red: 'var(--case-cap-red)',
  ivory: 'var(--case-cap-ivory)',
  amber: 'var(--case-cap-amber)',
  'dark-orange': 'var(--case-cap-dark-orange)',
  grey: 'var(--case-cap-grey)',
  'light-grey': 'var(--case-cap-light-grey)',
  green: 'var(--case-cap-green)',
  dark: 'var(--case-cap-dark)',
};

const KNOB_TICKS_STANDARD = Array.from({ length: 11 }, (_, idx) => {
  const tickAngle = ((-135 + idx * 27 - 90) * Math.PI) / 180;
  const r1 = 23.2;
  const r2 = idx === 0 || idx === 10 ? 27.6 : 26;
  return {
    idx,
    x1: 30 + Math.cos(tickAngle) * r1,
    y1: 28 + Math.sin(tickAngle) * r1,
    x2: 30 + Math.cos(tickAngle) * r2,
    y2: 28 + Math.sin(tickAngle) * r2,
    strokeWidth: idx === 0 || idx === 10 ? 1.55 : 1.05,
  };
});

const KNOB_TICKS_DETENT = Array.from({ length: 11 }, (_, idx) => {
  const tickAngle = ((-135 + idx * 27 - 90) * Math.PI) / 180;
  const r1 = 23.2;
  const r2 = idx === 5 ? 28.2 : idx === 0 || idx === 10 ? 27.6 : 26;
  return {
    idx,
    x1: 30 + Math.cos(tickAngle) * r1,
    y1: 28 + Math.sin(tickAngle) * r1,
    x2: 30 + Math.cos(tickAngle) * r2,
    y2: 28 + Math.sin(tickAngle) * r2,
    strokeWidth: idx === 5 ? 1.9 : 1.05,
  };
});

const KnobTicksSvg = React.memo<{
  width: number;
  height: number;
  centerDetent: boolean;
  stroke: string;
  activeStroke?: string;
  normalized?: number;
  stepCount?: number;
}>(({ width, height, centerDetent, stroke, activeStroke, normalized = 0, stepCount }) => {
  const ticks = React.useMemo(() => {
    if (stepCount && stepCount >= 2 && stepCount <= 16) {
      return Array.from({ length: stepCount }, (_, idx) => {
        const frac = stepCount === 1 ? 0.5 : idx / (stepCount - 1);
        const tickAngle = ((-135 + frac * 270 - 90) * Math.PI) / 180;
        const r1 = 22.8;
        const r2 = idx === 0 || idx === stepCount - 1 ? 28 : 26.8;
        return {
          idx,
          x1: 30 + Math.cos(tickAngle) * r1,
          y1: 28 + Math.sin(tickAngle) * r1,
          x2: 30 + Math.cos(tickAngle) * r2,
          y2: 28 + Math.sin(tickAngle) * r2,
          strokeWidth: 1.55,
          isCurrent: Math.abs(frac - normalized) < 0.5 / Math.max(1, stepCount - 1),
        };
      });
    }
    const base = centerDetent ? KNOB_TICKS_DETENT : KNOB_TICKS_STANDARD;
    return base.map((t) => ({
      ...t,
      isCurrent: activeStroke ? t.idx / 10 <= normalized + 0.01 : false,
    }));
  }, [centerDetent, stepCount, normalized, activeStroke]);

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 60 54"
      className="pointer-events-none absolute inset-0"
      aria-hidden="true"
    >
      {ticks.map((t) => (
        <line
          key={t.idx}
          x1={t.x1}
          y1={t.y1}
          x2={t.x2}
          y2={t.y2}
          stroke={t.isCurrent && activeStroke ? activeStroke : stroke}
          strokeWidth={t.strokeWidth}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
});

export const RotaryKnob: React.FC<RotaryKnobProps> = React.memo(({
  label,
  value,
  min,
  max,
  defaultValue,
  step,
  capColor = 'silver',
  pointerColor,
  tickColor,
  size = 'md',
  centerDetent = false,
  darkPanel = false,
  disabled = false,
  formatValue,
  formatEditValue,
  parseValue = parseBasicNumericInput,
  onChange,
  onTouchChange,
  ariaLabel,
  dataTestId,
  valueTestId,
  valueDisplayMode = 'hover',
  stepped = false,
  stepCount,
  visualStyle,
  hideLabel = false,
}) => {
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editSeed, setEditSeed] = useState<string | null>(null);
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const clickTimerRef = useRef<number | null>(null);
  const isTouchedRef = useRef(false);
  const dragTokenRef = useRef<object>({});
  const { beginDrag, endDrag } = useUiDragCoalesce();
  const onTouchChangeRef = useRef(onTouchChange);
  onTouchChangeRef.current = onTouchChange;
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const startValRef = useRef(value);
  const lastEmittedRef = useRef(value);
  const sliderRef = useRef<HTMLDivElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const tooltipBtnRef = useRef<HTMLButtonElement>(null);

  const notifyTouch = useCallback(
    (touched: boolean) => {
      if (isTouchedRef.current === touched) return;
      isTouchedRef.current = touched;
      if (touched) {
        beginDrag(dragTokenRef.current);
      } else {
        endDrag(dragTokenRef.current);
      }
      onTouchChangeRef.current?.(touched);
    },
    [beginDrag, endDrag]
  );

  useEffect(() => {
    const token = dragTokenRef.current;
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
      if (isTouchedRef.current) {
        isTouchedRef.current = false;
        endDrag(token);
        onTouchChangeRef.current?.(false);
      }
    };
  }, [endDrag]);

  const span = max - min;
  const normalized = span > 0 ? Math.max(0, Math.min(1, (value - min) / span)) : 0;
  const angleDeg = -135 + normalized * 270;
  const effectiveAriaLabel = ariaLabel ?? label;

  const clampAndStep = useCallback(
    (raw: number) => {
      if (max <= min) return Number(min.toFixed(4));
      let next = Math.max(min, Math.min(max, raw));
      if (centerDetent && !stepped) {
        const mid = (min + max) / 2;
        if (Math.abs(next - mid) < (max - min) * 0.025) {
          next = mid;
        }
      }
      if (step && step > 0) {
        // Align step grid to min so ranges like [1..11] or [0.05..1] never drift
        next = min + Math.round((next - min) / step) * step;
        next = Math.max(min, Math.min(max, next));
      }
      return Number(next.toFixed(4));
    },
    [min, max, step, centerDetent, stepped]
  );

  const clearPendingClickTimer = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  const openInlineEditor = useCallback(
    (seed: string | null = null) => {
      if (disabled) return;
      clearPendingClickTimer();
      setEditSeed(seed);
      setEditing(true);
    },
    [disabled]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || editing) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event without pointer capture
    }
    draggingRef.current = true;
    movedRef.current = false;
    setDragging(true);
    notifyTouch(true);
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    startValRef.current = value;
    lastEmittedRef.current = value;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    const dy = startYRef.current - e.clientY;
    const dx = e.clientX - startXRef.current;
    if (!movedRef.current && Math.hypot(dx, dy) < 3) {
      return;
    }
    movedRef.current = true;
    if (span <= 0) return;
    const travel = dy + dx * 0.75;
    const sensitivity = e.shiftKey ? 320 : 145;
    const delta = (travel / sensitivity) * span;
    const nextVal = clampAndStep(startValRef.current + delta);
    if (nextVal !== lastEmittedRef.current) {
      lastEmittedRef.current = nextVal;
      const nextNorm = Math.max(0, Math.min(1, (nextVal - min) / span));
      const nextAngle = -135 + nextNorm * 270;
      if (capRef.current) {
        capRef.current.style.transform = `rotate(${nextAngle}deg)`;
      }
      if (sliderRef.current) {
        sliderRef.current.setAttribute('aria-valuenow', String(nextVal));
      }
      if (tooltipBtnRef.current) {
        tooltipBtnRef.current.textContent = formatValue ? formatValue(nextVal) : nextVal.toFixed(1);
      }
      onChange(nextVal);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const wasMoved = movedRef.current;
    draggingRef.current = false;
    setDragging(false);
    notifyTouch(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (!wasMoved && !disabled && e.button === 0) {
      if (e.detail >= 2) {
        clearPendingClickTimer();
      } else {
        clearPendingClickTimer();
        clickTimerRef.current = window.setTimeout(() => {
          clickTimerRef.current = null;
          setEditSeed(null);
          setEditing(true);
        }, 185);
      }
    }
  };

  const latestWheelPropsRef = useRef({
    disabled,
    value,
    min,
    max,
    step,
    stepped,
    clampAndStep,
    onChange,
  });
  latestWheelPropsRef.current = {
    disabled,
    value,
    min,
    max,
    step,
    stepped,
    clampAndStep,
    onChange,
  };

  useEffect(() => {
    const el = sliderRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      const p = latestWheelPropsRef.current;
      if (p.disabled || p.max <= p.min) return;
      e.preventDefault();
      const dir = e.deltaY < 0 ? 1 : -1;
      const s = p.max - p.min;
      const stepBase = p.step && p.step > 0 ? p.step : 0;
      const inc = p.stepped && stepBase > 0
        ? stepBase
        : e.shiftKey
        ? Math.max(stepBase, s * 0.01)
        : Math.max(stepBase, s * 0.04);
      const nextVal = p.clampAndStep(p.value + dir * inc);
      if (nextVal !== p.value) {
        p.onChange(nextVal);
      }
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || span <= 0) return;
    const stepBase = step && step > 0 ? step : 0;
    const inc = stepped && stepBase > 0
      ? stepBase
      : e.shiftKey
      ? Math.max(stepBase, span * 0.01)
      : Math.max(stepBase, span * 0.04);
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clampAndStep(value + inc));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clampAndStep(value - inc));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(clampAndStep(min));
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(clampAndStep(max));
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      openInlineEditor(null);
    } else if (/^[0-9+\-.,]$/.test(e.key) || (centerDetent && /^[clrCLR]$/.test(e.key))) {
      e.preventDefault();
      openInlineEditor(e.key);
    }
  };

  const outerPx = size === 'xs' ? 29 : size === 'sm' ? 37 : size === 'xl' ? 60 : 45;
  const capPx = size === 'xs' ? 25 : size === 'sm' ? 32 : size === 'xl' ? 52 : 39;
  const padW = size === 'xs' ? 7 : size === 'xl' ? 14 : 12;
  const padH = size === 'xs' ? 3 : size === 'xl' ? 10 : 8;
  const displayVal = formatValue ? formatValue(value) : value.toFixed(1);
  const pointerIsLight =
    capColor === 'dark' ||
    capColor === 'blue' ||
    capColor === 'navy' ||
    capColor === 'dark-blue' ||
    capColor === 'red' ||
    capColor === 'dark-orange' ||
    capColor === 'grey' ||
    capColor === 'green';
  const resolvedTickStroke =
    visualStyle?.tickColor ??
    tickColor ??
    (darkPanel ? 'var(--case-ink-muted)' : 'var(--case-knob-tick)');
  const useHw = Boolean(visualStyle?.hardwareClass);
  const capShape = visualStyle?.capShape ?? 'round';
  const resolvedCapBg = visualStyle?.capBg ?? CAP_VAR_BG[capColor];
  const resolvedPointerColor =
    visualStyle?.pointerColor ?? pointerColor ?? (pointerIsLight ? '#ffffff' : '#141414');
  const resolvedLabelColor =
    visualStyle?.labelColor ?? (darkPanel ? 'var(--case-ink)' : 'var(--case-face-ink)');
  const resolvedValueColor = visualStyle?.valueColor ?? 'var(--case-accent)';
  const resolvedValueBg = visualStyle?.valueBg ?? 'var(--case-well)';
  const resolvedValueBorder = visualStyle?.valueBorder ?? 'var(--case-border)';
  const showAlwaysValue = valueDisplayMode === 'always';

  const outerStyle: React.CSSProperties & { '--fx-focus-ring'?: string } = {
    width: outerPx,
    height: outerPx,
    backgroundColor: visualStyle?.ringBg ?? 'var(--case-knob-ring)',
    borderColor: visualStyle?.ringBorder ?? 'var(--case-knob-stroke)',
    ...(visualStyle?.focusRingColor ? { '--fx-focus-ring': visualStyle.focusRingColor } : {}),
  };

  return (
    <div className={`relative flex flex-col items-center select-none group ${disabled ? 'opacity-45' : ''}`}>
      <div
        className="relative flex items-center justify-center"
        style={{ width: outerPx + padW, height: outerPx + padH }}
      >
        <KnobTicksSvg
          width={outerPx + padW}
          height={outerPx + padH}
          centerDetent={centerDetent}
          stroke={resolvedTickStroke}
          activeStroke={visualStyle?.tickActiveColor}
          normalized={normalized}
          stepCount={stepCount}
        />

        <div
          ref={sliderRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          data-testid={dataTestId}
          aria-label={effectiveAriaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-disabled={disabled}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          onDoubleClick={() => {
            clearPendingClickTimer();
            if (!disabled) onChange(clampAndStep(defaultValue));
          }}
          title={`${label}: ${displayVal} (Clic para escribir · Doble clic para restablecer)`}
          style={outerStyle}
          className={`relative flex items-center justify-center rounded-full border touch-none focus:outline-none ${
            useHw
              ? 'case-fx-knob-outer'
              : 'focus-visible:ring-2 focus-visible:ring-[var(--case-accent)]'
          } ${disabled ? 'cursor-not-allowed' : 'cursor-ns-resize'}`}
        >
          <div
            ref={capRef}
            data-shape={useHw ? capShape : undefined}
            style={{
              width: capPx,
              height: capPx,
              transform: `rotate(${angleDeg}deg)`,
              willChange: dragging ? 'transform' : 'auto',
              backgroundColor: resolvedCapBg,
              borderColor: visualStyle?.capBorder ?? 'rgba(0, 0, 0, 0.6)',
            }}
            className={`relative rounded-full border ${useHw ? 'case-fx-knob-cap' : ''}`}
          >
            {capShape === 'chickenhead' && useHw ? (
              <div
                style={{
                  backgroundColor: resolvedCapBg,
                  borderColor: visualStyle?.capBorder ?? 'rgba(0, 0, 0, 0.7)',
                  top: -Math.round(capPx * 0.14),
                }}
                className="absolute left-1/2 -translate-x-1/2 w-[7px] h-[55%] rounded-t-[3px] border flex justify-center pt-[2px]"
              >
                <div
                  style={{ backgroundColor: resolvedPointerColor }}
                  className="w-[2px] h-[65%] rounded-full"
                />
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: resolvedPointerColor,
                  width: visualStyle?.pointerWidth ?? 2.5,
                }}
                className={`absolute left-1/2 top-[1.5px] -translate-x-1/2 ${
                  size === 'xs' ? 'h-[10px]' : size === 'xl' ? 'h-[16px]' : 'h-[12px]'
                } rounded-full`}
              />
            )}
          </div>
        </div>

        {editing ? (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40">
            <InlineNumericValue
              value={value}
              min={min}
              max={max}
              ariaLabel={effectiveAriaLabel}
              displayText={displayVal}
              formatEditValue={formatEditValue}
              parseEditValue={parseValue}
              disabled={disabled}
              editing={editing}
              onEditingChange={(next) => {
                setEditing(next);
                if (!next) setEditSeed(null);
              }}
              initialSeed={editSeed}
              renderDisplayButton={false}
              inputClassName="w-[54px] text-[10px] py-0.5"
              onCommit={(nextVal) => onChange(clampAndStep(nextVal))}
            />
          </div>
        ) : !showAlwaysValue ? (
          <button
            ref={tooltipBtnRef}
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openInlineEditor(null);
            }}
            style={{
              backgroundColor: resolvedValueBg,
              color: resolvedValueColor,
              borderColor: resolvedValueBorder,
            }}
            className={`absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-[2px] text-[10px] font-mono tabular-nums border whitespace-nowrap z-30 ${
              dragging
                ? 'opacity-100 pointer-events-none'
                : disabled
                ? 'opacity-0 pointer-events-none'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto cursor-text'
            }`}
            title="Clic para escribir valor"
          >
            {displayVal}
          </button>
        ) : null}
      </div>

      {!hideLabel && (
        <span
          style={{ color: resolvedLabelColor }}
          className={`${
            size === 'xs' ? 'mt-0 text-[8px]' : 'mt-0.5 text-[9.5px]'
          } font-display font-bold tracking-[0.04em] uppercase leading-tight text-center max-w-[92px] truncate ${
            useHw ? 'case-fx-silkscreen' : 'whitespace-nowrap'
          }`}
          title={label}
        >
          {label}
        </span>
      )}

      {showAlwaysValue && (
        <InlineNumericValue
          displayRef={tooltipBtnRef}
          value={value}
          min={min}
          max={max}
          ariaLabel={effectiveAriaLabel}
          dataTestId={valueTestId}
          displayText={displayVal}
          formatEditValue={formatEditValue}
          parseEditValue={parseValue}
          disabled={disabled}
          style={{
            backgroundColor: resolvedValueBg,
            color: resolvedValueColor,
            borderColor: resolvedValueBorder,
          }}
          className="mt-0.5 px-1 py-0 text-[9.5px] font-bold border leading-tight max-w-[96px] truncate"
          inputClassName="mt-0.5 w-14 text-[9.5px] py-0"
          title={`Clic para escribir ${label}`}
          onCommit={(nextVal) => onChange(clampAndStep(nextVal))}
        />
      )}
    </div>
  );
});
