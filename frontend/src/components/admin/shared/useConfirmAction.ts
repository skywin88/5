"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Xac nhan 2 buoc an toan cho ban phim, cam ung va chuot: tu huy sau durationMs thay vi onMouseLeave.
 */
export function useConfirmAction<T extends string = string>(durationMs = 4000) {
  const [armedId, setArmedId] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const reset = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmedId(null);
  }, []);

  useEffect(() => reset, [reset]);

  const armOrConfirm = useCallback(
    (id: T, action: () => void | Promise<void>) => {
      if (armedId !== id) {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        setArmedId(id);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setArmedId(null);
        }, durationMs);
        return false;
      }
      reset();
      void action();
      return true;
    },
    [armedId, durationMs, reset],
  );

  return useMemo(() => ({ armedId, armOrConfirm, reset }), [armedId, armOrConfirm, reset]);
}
