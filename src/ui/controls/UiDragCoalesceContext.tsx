import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';

export interface UiDragCoalesceContextValue {
  beginDrag: (token: object) => void;
  endDrag: (token: object) => void;
}

const NOOP_CONTEXT: UiDragCoalesceContextValue = {
  beginDrag: () => {},
  endDrag: () => {},
};

const UiDragCoalesceContext = createContext<UiDragCoalesceContextValue>(NOOP_CONTEXT);

export const UiDragCoalesceProvider: React.FC<{
  value: UiDragCoalesceContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <UiDragCoalesceContext.Provider value={value}>{children}</UiDragCoalesceContext.Provider>
);

export function useUiDragCoalesce(): UiDragCoalesceContextValue {
  return useContext(UiDragCoalesceContext);
}

/**
 * Returns pointer/cleanup props for native `<input type="range">` controls
 * that are not already wired to `onAutomationTouch` so continuous drags
 * coalesce React root snapshot reconciliations until pointer release.
 */
export function useCoalescedRangeDragProps() {
  const { beginDrag, endDrag } = useUiDragCoalesce();
  const tokenRef = useRef<object>({});

  useEffect(() => {
    const token = tokenRef.current;
    return () => {
      endDrag(token);
    };
  }, [endDrag]);

  const onPointerDown = useCallback((_e?: React.PointerEvent<HTMLInputElement>) => {
    beginDrag(tokenRef.current);
  }, [beginDrag]);

  const onPointerUp = useCallback((_e?: React.PointerEvent<HTMLInputElement>) => {
    endDrag(tokenRef.current);
  }, [endDrag]);

  const onPointerCancel = useCallback((_e?: React.PointerEvent<HTMLInputElement>) => {
    endDrag(tokenRef.current);
  }, [endDrag]);

  return useMemo(
    () => ({
      onPointerDown,
      onPointerUp,
      onPointerCancel,
    }),
    [onPointerDown, onPointerUp, onPointerCancel]
  );
}
