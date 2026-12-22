import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatFaderScaleEditValue,
  InlineNumericValue,
  parseBasicNumericInput,
  parseFaderScaleInput,
} from './InlineNumericValue';
import { useUiDragCoalesce } from './UiDragCoalesceContext';

export interface LinearFaderScaleMark {
  pos: number; // 0..1 normalized
  text: string;
  major?: boolean;
  unity?: boolean;
}

export interface LinearFaderVisualStyle {
  slotBg?: string;
  slotBorder?: string;
  fillColor?: string;
  capBg?: string;
  capBorder?: string;
  lineColor?: string;
  tickColor?: string;
  accentColor?: string;
  labelColor?: string;
  valueColor?: string;
  valueBg?: string;
  valueBorder?: string;
  focusRingColor?: string;
  trackLengthPx?: number;
  hardwareClass?: boolean;
}

interface LinearFaderProps {
  label: string;
  value: number;
  defaultValue?: number;
  variant?: 'channel' | 'master' | 'x15';
  compact?: boolean;
  onChange: (value: number) => void;
  onTouchChange?: (touched: boolean) => void;
  /** Opt-in parameterized FX mode (omitting min & max keeps exact legacy 0..1 console mode) */
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  orientation?: 'vertical' | 'horizontal';
  snapValue?: number;
  scaleMarks?: readonly LinearFaderScaleMark[];
  formatValue?: (val: number) => string;
  formatEditValue?: (val: number) => string;
  parseValue?: (raw: string) => number | null;
  ariaLabel?: string;
  dataTestId?: string;
  valueTestId?: string;
  valueDisplayMode?: 'inline' | 'header' | 'hidden';
  visualStyle?: LinearFaderVisualStyle;
  hideLabel?: boolean;
}

const SCALE_MARKS = [
  { pos: 1.0, text: '10', major: true },
  { pos: 0.85, text: '8', major: false },
  { pos: 0.7, text: '7', major: true, unity: true },
  { pos: 0.5, text: '5', major: true },
  { pos: 0.3, text: '3', major: false },
  { pos: 0.15, text: '1', major: false },
  { pos: 0.0, text: '0', major: true },
];

const X15_SCALE_MARKS = [
  { pos: 1.0, text: '10', major: true, unityZone: false },
  { pos: 0.9, text: '9', major: false, unityZone: false },
  { pos: 0.8, text: '8', major: true, unityZone: true },
  { pos: 0.7, text: '7', major: true, unityZone: true },
  { pos: 0.6, text: '6', major: false, unityZone: false },
  { pos: 0.5, text: '5', major: true, unityZone: false },
  { pos: 0.4, text: '4', major: false, unityZone: false },
  { pos: 0.3, text: '3', major: false, unityZone: false },
  { pos: 0.2, text: '2', major: false, unityZone: false },
  { pos: 0.1, text: '1', major: false, unityZone: false },
  { pos: 0.0, text: '0', major: true, unityZone: false },
];

const LinearFaderScaleOverlay = React.memo<{
  isX15: boolean;
  compact: boolean;
  mutedText: string;
  customMarks?: readonly LinearFaderScaleMark[];
  accentColor?: string;
}>(({ isX15, compact, mutedText, customMarks, accentColor }) => {
  if (customMarks && customMarks.length > 0) {
    const accent = accentColor ?? 'var(--case-accent)';
    return (
      <>
        {customMarks.map((m) => (
          <div
            key={`${m.pos}-${m.text}`}
            className={`pointer-events-none absolute left-0 right-0 flex items-center justify-between ${
              compact ? 'px-0.5' : 'px-1'
            }`}
            style={{ bottom: `calc(${Math.max(0, Math.min(1, m.pos)) * 100}% - 4px)` }}
          >
            <div className="flex items-center gap-0.5">
              <span
                style={{ color: m.unity ? accent : mutedText }}
                className={`text-[7.5px] font-mono tabular-nums leading-none ${
                  m.unity || m.major ? 'font-bold' : ''
                }`}
              >
                {m.text}
              </span>
              <span
                style={{ backgroundColor: m.unity ? accent : mutedText }}
                className={`block h-[1px] ${m.major ? 'w-2' : 'w-1'}`}
              />
            </div>
            <span
              style={{ backgroundColor: m.unity ? accent : mutedText }}
              className={`block h-[1px] ${m.major ? 'w-2' : 'w-1'}`}
            />
          </div>
        ))}
      </>
    );
  }

  return isX15 ? (
    <>
      {/* X-15 flat unity zone indicator */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[36px] border-y border-[#f1ede4]/40"
        style={{
          bottom: '70%',
          height: '10%',
        }}
      />
      {X15_SCALE_MARKS.map((m) => (
        <div
          key={m.text}
          className="pointer-events-none absolute left-0 right-0 flex items-center justify-between px-0.5"
          style={{ bottom: `calc(${m.pos * 100}% - 4px)` }}
        >
          <div className="flex items-center gap-[3px]">
            <span
              style={{ color: '#e6e2d8' }}
              className={`text-[7.5px] font-mono tabular-nums leading-none ${
                m.major ? 'font-bold' : ''
              }`}
            >
              {m.text}
            </span>
            <span
              style={{ backgroundColor: '#e6e2d8' }}
              className={`block h-[1px] ${m.major ? 'w-2.5' : 'w-1.5'}`}
            />
          </div>
          <div className="flex items-center gap-[3px]">
            <span
              style={{ backgroundColor: '#e6e2d8' }}
              className={`block h-[1px] ${m.major ? 'w-2.5' : 'w-1.5'}`}
            />
            <span
              style={{ color: '#e6e2d8' }}
              className={`text-[7.5px] font-mono tabular-nums leading-none ${
                m.major ? 'font-bold' : ''
              }`}
            >
              {m.text}
            </span>
          </div>
        </div>
      ))}
    </>
  ) : (
    <>
      <div
        className="absolute left-1/2 -translate-x-1/2 w-10 pointer-events-none"
        style={{
          bottom: '64%',
          height: '12%',
          backgroundColor: accentColor ?? 'var(--case-accent)',
          opacity: 0.16,
        }}
      />

      {SCALE_MARKS.map((m) => (
        <div
          key={m.text}
          className={`pointer-events-none absolute left-0 right-0 flex items-center justify-between ${
            compact ? 'px-0.5' : 'px-1'
          }`}
          style={{ bottom: `calc(${m.pos * 100}% - 5px)` }}
        >
          <div className="flex items-center gap-1">
            <span
              style={{ color: m.unity ? accentColor ?? 'var(--case-accent)' : mutedText }}
              className={`text-[9px] font-mono tabular-nums leading-none ${
                m.unity ? 'font-bold' : ''
              }`}
            >
              {m.text}
            </span>
            <span
              style={{ backgroundColor: m.unity ? accentColor ?? 'var(--case-accent)' : mutedText }}
              className={`block h-[1px] ${m.major ? 'w-2.5' : 'w-1.5'}`}
            />
          </div>
          <span
            style={{ backgroundColor: m.unity ? accentColor ?? 'var(--case-accent)' : mutedText }}
            className={`block h-[1px] ${m.major ? 'w-2.5' : 'w-1.5'}`}
          />
        </div>
      ))}
    </>
  );
});

export const LinearFader: React.FC<LinearFaderProps> = React.memo(({
  label,
  value,
  defaultValue = 0,
  variant = 'channel',
  compact = false,
  onChange,
  onTouchChange,
  min,
  max,
  step,
  disabled = false,
  orientation = 'vertical',
  snapValue,
  scaleMarks,
  formatValue,
  formatEditValue,
  parseValue,
  ariaLabel,
  dataTestId,
  valueTestId,
  valueDisplayMode = 'inline',
  visualStyle,
  hideLabel = false,
}) => {
  const isParameterized = min !== undefined || max !== undefined;
  const effMin = min ?? 0;
  const effMax = max ?? 1;
  const span = effMax - effMin;
  const effSnap = isParameterized ? snapValue : (snapValue ?? 0.7);
  const isHorizontal = orientation === 'horizontal';
  const useHw = Boolean(visualStyle?.hardwareClass);
  const effectiveAriaLabel = ariaLabel ?? label;

  const trackRef = useRef<HTMLDivElement>(null);
  const carrierRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const numericDisplayRef = useRef<HTMLButtonElement>(null);
  const dragRectRef = useRef<DOMRect | null>(null);
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const clickTimerRef = useRef<number | null>(null);
  const isTouchedRef = useRef(false);
  const dragTokenRef = useRef<object>({});
  const { beginDrag, endDrag } = useUiDragCoalesce();
  const onTouchChangeRef = useRef(onTouchChange);
  onTouchChangeRef.current = onTouchChange;
  const [dragging, setDragging] = useState(false);
  const [faderEditing, setFaderEditing] = useState(false);
  const [faderEditSeed, setFaderEditSeed] = useState<string | null>(null);

  const clampAndSnap = useCallback(
    (raw: number) => {
      if (effMax <= effMin) return Number(effMin.toFixed(4));
      let clamped = Math.max(effMin, Math.min(effMax, raw));
      if (effSnap !== undefined && Number.isFinite(effSnap)) {
        const tol = (effMax - effMin) * 0.018;
        if (Math.abs(clamped - effSnap) < tol) {
          clamped = effSnap;
        }
      }
      if (isParameterized && step && step > 0) {
        clamped = effMin + Math.round((clamped - effMin) / step) * step;
        clamped = Math.max(effMin, Math.min(effMax, clamped));
      }
      return Number(clamped.toFixed(isParameterized ? 4 : 3));
    },
    [effMin, effMax, effSnap, isParameterized, step]
  );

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

  const clearPendingClickTimer = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  const openFaderEditor = useCallback(
    (seed: string | null = null) => {
      if (disabled) return;
      clearPendingClickTimer();
      setFaderEditSeed(seed);
      setFaderEditing(true);
    },
    [disabled]
  );

  const formatDisplayText = (val: number) => {
    if (formatValue) return formatValue(val);
    if (!isParameterized) return (val * 10).toFixed(1);
    const dec = step && step < 0.1 ? 2 : step && step < 1 ? 1 : 0;
    return val.toFixed(dec);
  };

  const updateFromClientPos = (clientX: number, clientY: number) => {
    const el = trackRef.current;
    const rect = dragRectRef.current ?? el?.getBoundingClientRect() ?? null;
    if (!rect || span <= 0) return;
    const normRaw = isHorizontal
      ? (clientX - rect.left) / Math.max(1, rect.width)
      : 1 - (clientY - rect.top) / Math.max(1, rect.height);
    const normClamped = Math.max(0, Math.min(1, normRaw));
    const nextVal = clampAndSnap(effMin + normClamped * span);
    const nextNorm = Math.max(0, Math.min(1, (nextVal - effMin) / span));
    const nextText = formatDisplayText(nextVal);
    if (el) {
      el.setAttribute(
        'aria-valuenow',
        isParameterized ? String(nextVal) : String(Number((nextVal * 10).toFixed(1)))
      );
    }
    if (carrierRef.current) {
      carrierRef.current.style.transform = isHorizontal
        ? `translate3d(${(nextNorm * 100).toFixed(3)}%, 0, 0)`
        : `translate3d(0, ${((1 - nextNorm) * 100).toFixed(3)}%, 0)`;
    }
    if (fillRef.current) {
      if (isHorizontal) {
        fillRef.current.style.width = `${(nextNorm * 100).toFixed(2)}%`;
      } else {
        fillRef.current.style.height = `${(nextNorm * 100).toFixed(2)}%`;
      }
    }
    if (numericDisplayRef.current) {
      numericDisplayRef.current.textContent = nextText;
    }
    onChange(nextVal);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || faderEditing) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event without pointer capture
    }
    draggingRef.current = true;
    dragRectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
    movedRef.current = false;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    setDragging(true);
    notifyTouch(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;
    if (!movedRef.current && Math.hypot(dx, dy) < 3) {
      return;
    }
    movedRef.current = true;
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const wasMoved = movedRef.current;
    draggingRef.current = false;
    dragRectRef.current = null;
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
        // Jump immediately on click along horizontal FX tracks, or open editor for legacy vertical faders
        if (isParameterized && isHorizontal) {
          updateFromClientPos(e.clientX, e.clientY);
        } else {
          clearPendingClickTimer();
          clickTimerRef.current = window.setTimeout(() => {
            clickTimerRef.current = null;
            setFaderEditSeed(null);
            setFaderEditing(true);
          }, 185);
        }
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || span <= 0) return;
    const inc = isParameterized
      ? Math.max(step ?? 0, e.shiftKey ? span * 0.01 : span * 0.03)
      : 0.03;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clampAndSnap(value + inc));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clampAndSnap(value - inc));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(clampAndSnap(effMin));
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(clampAndSnap(effMax));
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      openFaderEditor(null);
    } else if (/^[0-9+\-.,]$/.test(e.key)) {
      e.preventDefault();
      openFaderEditor(e.key);
    }
  };

  const isMaster = variant === 'master';
  const isX15 = variant === 'x15';
  const norm = span > 0 ? Math.max(0, Math.min(1, (value - effMin) / span)) : 0;
  const displayText = formatDisplayText(value);
  const scaleText = (value * 10).toFixed(1);
  const dbText =
    value <= 0.01
      ? '-∞ dB'
      : `${(20 * Math.log10(Math.pow(value / 0.7, 1.8))).toFixed(1)} dB`;
  const primaryText =
    visualStyle?.labelColor ?? (isMaster ? 'var(--case-ink)' : 'var(--case-face-ink)');
  const mutedText =
    visualStyle?.tickColor ?? (isMaster ? 'var(--case-ink-muted)' : 'var(--case-face-ink-muted)');
  const resolvedValueColor =
    visualStyle?.valueColor ?? (isMaster ? 'var(--case-accent)' : mutedText);
  const effFormatEdit =
    formatEditValue ?? (isParameterized ? undefined : formatFaderScaleEditValue);
  const effParseEdit =
    parseValue ?? (isParameterized ? parseBasicNumericInput : parseFaderScaleInput);
  const effAriaEditLabel = isParameterized ? effectiveAriaLabel : `${label} (0 a 10)`;
  const carrierTranslateY = ((1 - norm) * 100).toFixed(3);
  const carrierTranslateX = (norm * 100).toFixed(3);
  const capTopPx = isX15 ? (compact ? -11 : -8) : (compact ? -12 : -15);
  const focusStyle = visualStyle?.focusRingColor
    ? ({ '--fx-focus-ring': visualStyle.focusRingColor } as React.CSSProperties)
    : undefined;

  if (isHorizontal) {
    const trackH = compact ? 14 : 20;
    const slotH = compact ? 4 : 6;
    const capW = compact ? 10 : 14;
    const capH = compact ? 13 : 18;
    const accent = visualStyle?.accentColor ?? 'var(--case-accent)';
    return (
      <div
        className={`flex flex-col gap-1 select-none w-full min-w-0 ${
          disabled ? 'opacity-45' : ''
        }`}
      >
        {valueDisplayMode === 'header' && (!hideLabel || valueTestId) && (
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono leading-none">
            {!hideLabel && (
              <span
                style={{ color: primaryText }}
                className={`font-display font-bold tracking-[0.04em] uppercase truncate ${
                  useHw ? 'case-fx-silkscreen' : ''
                }`}
              >
                {label}
              </span>
            )}
            <InlineNumericValue
              displayRef={numericDisplayRef}
              value={value}
              min={effMin}
              max={effMax}
              ariaLabel={effAriaEditLabel}
              dataTestId={valueTestId}
              displayText={displayText}
              formatEditValue={effFormatEdit}
              parseEditValue={effParseEdit}
              disabled={disabled}
              style={{
                color: resolvedValueColor,
                backgroundColor: visualStyle?.valueBg,
                borderColor: visualStyle?.valueBorder,
              }}
              className={`font-bold text-[10px] px-1 py-0 shrink-0 ${
                visualStyle?.valueBg ? 'border rounded-[2px]' : ''
              }`}
              inputClassName="w-14 text-[10px]"
              onCommit={(nextVal) => onChange(clampAndSnap(nextVal))}
            />
          </div>
        )}

        <div className="flex items-center gap-1.5 w-full min-w-0">
          <div
            ref={trackRef}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            data-testid={dataTestId}
            aria-label={effectiveAriaLabel}
            aria-valuemin={isParameterized ? effMin : 0}
            aria-valuemax={isParameterized ? effMax : 10}
            aria-valuenow={isParameterized ? value : Number((value * 10).toFixed(1))}
            aria-disabled={disabled}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleKeyDown}
            onDoubleClick={() => {
              clearPendingClickTimer();
              if (!disabled) onChange(clampAndSnap(defaultValue));
            }}
            title={`${label}: ${displayText} (Doble clic para restablecer)`}
            style={{ height: trackH, ...focusStyle }}
            className={`relative flex-1 min-w-[44px] flex items-center touch-none focus:outline-none ${
              useHw ? 'case-fx-fader-track' : ''
            } ${disabled ? 'cursor-not-allowed' : 'cursor-ew-resize'}`}
          >
            {/* Recessed slot */}
            <div
              style={{
                height: slotH,
                backgroundColor: visualStyle?.slotBg ?? '#0e1014',
                borderColor: visualStyle?.slotBorder ?? 'rgba(0,0,0,0.75)',
              }}
              className={`relative w-full rounded-full border overflow-hidden ${
                useHw ? 'case-fx-fader-slot' : ''
              }`}
            >
              <div
                ref={fillRef}
                style={{
                  width: `${(norm * 100).toFixed(2)}%`,
                  backgroundColor: visualStyle?.fillColor ?? accent,
                  opacity: 0.72,
                }}
                className="h-full pointer-events-none"
              />
            </div>

            {/* Subtle detent ticks for horizontal faders */}
            {!compact && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -bottom-[2px] flex justify-between px-[6px]"
              >
                {[0, 1, 2, 3, 4].map((t) => (
                  <span
                    key={t}
                    style={{ backgroundColor: mutedText, opacity: t === 2 ? 0.85 : 0.45 }}
                    className={`block w-[1px] ${t === 0 || t === 2 || t === 4 ? 'h-[4px]' : 'h-[2.5px]'}`}
                  />
                ))}
              </div>
            )}

            {/* Sliding hardware cap */}
            <div
              ref={carrierRef}
              style={{
                transform: `translate3d(${carrierTranslateX}%, 0, 0)`,
                willChange: dragging ? 'transform' : 'auto',
                left: capW / 2,
                right: capW / 2,
              }}
              className="pointer-events-none absolute inset-y-0"
            >
              <div
                style={{
                  width: capW,
                  height: capH,
                  left: -capW / 2,
                  backgroundColor: visualStyle?.capBg ?? '#d6d4cf',
                  borderColor: visualStyle?.capBorder ?? 'rgba(0,0,0,0.7)',
                }}
                className={`absolute top-1/2 -translate-y-1/2 rounded-[2px] border flex items-center justify-center ${
                  useHw ? 'case-fx-fader-cap' : ''
                }`}
              >
                <div
                  style={{
                    backgroundColor: visualStyle?.lineColor ?? accent,
                  }}
                  className={`w-[2px] ${compact ? 'h-[7px]' : 'h-[10px]'} rounded-full`}
                />
              </div>
            </div>

            {faderEditing && (
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40">
                <InlineNumericValue
                  value={value}
                  min={effMin}
                  max={effMax}
                  ariaLabel={effAriaEditLabel}
                  displayText={displayText}
                  formatEditValue={effFormatEdit}
                  parseEditValue={effParseEdit}
                  disabled={disabled}
                  editing={faderEditing}
                  onEditingChange={(next) => {
                    setFaderEditing(next);
                    if (!next) setFaderEditSeed(null);
                  }}
                  initialSeed={faderEditSeed}
                  renderDisplayButton={false}
                  inputClassName="w-[54px] text-[10px] py-0.5"
                  onCommit={(nextVal) => onChange(clampAndSnap(nextVal))}
                />
              </div>
            )}
          </div>

          {valueDisplayMode === 'inline' && (
            <InlineNumericValue
              displayRef={numericDisplayRef}
              value={value}
              min={effMin}
              max={effMax}
              ariaLabel={effAriaEditLabel}
              dataTestId={valueTestId}
              displayText={displayText}
              formatEditValue={effFormatEdit}
              parseEditValue={effParseEdit}
              disabled={disabled}
              style={{ color: resolvedValueColor }}
              className={`${compact ? 'text-[8.5px] min-w-[28px]' : 'text-[10px] min-w-[34px]'} text-right font-bold leading-none shrink-0`}
              inputClassName="w-12 text-[9px]"
              onCommit={(nextVal) => onChange(clampAndSnap(nextVal))}
            />
          )}
        </div>
      </div>
    );
  }

  const outerHeightClass = visualStyle?.trackLengthPx
    ? undefined
    : compact
    ? 'h-[114px] px-0.5'
    : 'h-[148px] px-1';
  const innerHeightStyle = visualStyle?.trackLengthPx
    ? { height: visualStyle.trackLengthPx }
    : undefined;

  return (
    <div
      className={`flex flex-col items-center select-none w-full ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div
        className={`relative flex items-center justify-center w-full ${
          outerHeightClass ?? 'px-1 py-2'
        }`}
      >
        <div
          style={innerHeightStyle}
          className={`relative w-full flex items-center justify-center ${
            innerHeightStyle ? '' : compact ? 'h-[98px]' : 'h-[126px]'
          }`}
        >
          <LinearFaderScaleOverlay
            isX15={isX15}
            compact={compact}
            mutedText={mutedText}
            customMarks={scaleMarks}
            accentColor={visualStyle?.accentColor}
          />

          <div
            ref={trackRef}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            data-testid={dataTestId}
            aria-label={effectiveAriaLabel}
            aria-valuemin={isParameterized ? effMin : 0}
            aria-valuemax={isParameterized ? effMax : 10}
            aria-valuenow={isParameterized ? value : Number((value * 10).toFixed(1))}
            aria-disabled={disabled}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleKeyDown}
            onDoubleClick={() => {
              clearPendingClickTimer();
              if (!disabled) onChange(clampAndSnap(defaultValue));
            }}
            title={
              isParameterized
                ? `${label}: ${displayText} — Clic para escribir · Doble clic para restablecer`
                : `${label}: ${scaleText} (${dbText}) — Clic para escribir (0 a 10) · Doble clic para restablecer`
            }
            style={focusStyle}
            className={`relative w-10 h-full flex items-center justify-center touch-none focus:outline-none rounded ${
              useHw ? 'case-fx-fader-track' : ''
            } ${disabled ? 'cursor-not-allowed' : 'cursor-ns-resize'}`}
          >
            <div
              style={{
                backgroundColor: visualStyle?.slotBg ?? 'var(--case-fader-slot)',
                borderColor:
                  visualStyle?.slotBorder ?? (isX15 ? '#020203' : 'var(--case-border)'),
              }}
              className={`${isX15 ? 'w-[6px]' : 'w-[5px]'} h-full rounded-full border overflow-hidden relative ${
                useHw ? 'case-fx-fader-slot' : ''
              }`}
            >
              {isParameterized && visualStyle?.fillColor && (
                <div
                  ref={fillRef}
                  style={{
                    height: `${(norm * 100).toFixed(2)}%`,
                    backgroundColor: visualStyle.fillColor,
                    opacity: 0.55,
                  }}
                  className="absolute bottom-0 inset-x-0 pointer-events-none"
                />
              )}
            </div>

            <div
              ref={carrierRef}
              style={{
                transform: `translate3d(0, ${carrierTranslateY}%, 0)`,
                willChange: dragging ? 'transform' : 'auto',
              }}
              className="pointer-events-none absolute inset-0"
            >
              {isX15 ? (
                <div
                  style={{
                    top: capTopPx,
                    backgroundColor: '#17191e',
                    borderColor: '#040507',
                  }}
                  className="absolute left-1/2 -translate-x-1/2 w-[32px] h-[22px] rounded-[2px] border flex flex-col items-center justify-between py-[2px] pointer-events-none"
                >
                  <div className="w-[26px] h-[3px] border-y border-white/15 bg-[#101216]" />
                  <div className="w-full h-[5px] bg-[#0a0b0e] border-y border-black/60 flex items-center justify-center">
                    <div
                      style={{ backgroundColor: '#f5c71a' }}
                      className="w-[26px] h-[2px] rounded-[0.5px]"
                    />
                  </div>
                  <div className="w-[26px] h-[3px] border-y border-white/15 bg-[#101216]" />
                </div>
              ) : (
                <div
                  style={{
                    top: capTopPx,
                    backgroundColor:
                      visualStyle?.capBg ??
                      (isMaster ? 'var(--case-fader-cap-master)' : 'var(--case-fader-cap)'),
                    borderColor: visualStyle?.capBorder ?? 'rgba(0, 0, 0, 0.55)',
                  }}
                  className={`absolute left-1/2 -translate-x-1/2 ${
                    compact ? 'w-[28px] h-[20px]' : 'w-[30px] h-[30px]'
                  } rounded-[3px] border flex items-center justify-center pointer-events-none ${
                    useHw ? 'case-fx-fader-cap' : ''
                  }`}
                >
                  <div
                    style={{
                      borderColor: 'rgba(0, 0, 0, 0.25)',
                    }}
                    className={`w-full ${compact ? 'h-[6px]' : 'h-[8px]'} border-y flex items-center justify-center`}
                  >
                    <div
                      style={{
                        backgroundColor:
                          visualStyle?.lineColor ??
                          (isMaster
                            ? 'var(--case-fader-line-master)'
                            : 'var(--case-fader-line)'),
                      }}
                      className={compact ? 'w-5 h-[2px]' : 'w-4 h-[2px]'}
                    />
                  </div>
                </div>
              )}
            </div>

            {faderEditing && (
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40">
                <InlineNumericValue
                  value={value}
                  min={effMin}
                  max={effMax}
                  ariaLabel={effAriaEditLabel}
                  displayText={isParameterized ? displayText : scaleText}
                  formatEditValue={effFormatEdit}
                  parseEditValue={effParseEdit}
                  disabled={disabled}
                  editing={faderEditing}
                  onEditingChange={(next) => {
                    setFaderEditing(next);
                    if (!next) setFaderEditSeed(null);
                  }}
                  initialSeed={faderEditSeed}
                  renderDisplayButton={false}
                  inputClassName="w-[54px] text-[10px] py-0.5"
                  onCommit={(nextVal) => onChange(clampAndSnap(nextVal))}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {valueDisplayMode !== 'hidden' && (
        <div className={`flex flex-col items-center ${compact ? 'mt-0' : 'mt-0.5'}`}>
          <InlineNumericValue
            displayRef={numericDisplayRef}
            value={value}
            min={effMin}
            max={effMax}
            ariaLabel={effAriaEditLabel}
            dataTestId={valueTestId}
            displayText={isParameterized ? displayText : scaleText}
            formatEditValue={effFormatEdit}
            parseEditValue={effParseEdit}
            disabled={disabled}
            style={{
              color: resolvedValueColor,
              backgroundColor: visualStyle?.valueBg,
              borderColor: visualStyle?.valueBorder,
            }}
            className={`${compact ? 'text-[8.5px]' : 'text-[10px]'} leading-none mb-0.5 px-0.5 ${
              visualStyle?.valueBg ? 'border rounded-[2px] py-0.5 px-1 font-bold' : ''
            }`}
            inputClassName={compact ? 'w-12 text-[8.5px] mb-0.5' : 'w-14 text-[10px] mb-0.5'}
            title={
              isParameterized
                ? `Clic para escribir ${label}`
                : `Clic para escribir valor (0 a 10) · ${dbText}`
            }
            onCommit={(nextVal) => onChange(clampAndSnap(nextVal))}
          />
          {!hideLabel && (
            <span
              style={{ color: primaryText }}
              className={`${
                compact ? 'text-[8.5px]' : 'text-[10px]'
              } font-display font-bold tracking-[0.08em] uppercase leading-none whitespace-nowrap ${
                useHw ? 'case-fx-silkscreen' : ''
              }`}
            >
              {label}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
