import { useEffect, useRef, useState } from "react";

/** Counts down `ms` and restarts whenever the underlying value changes. */
export function useCountdown(ms: number | null): number {
  const [remaining, setRemaining] = useState(ms ?? 0);

  useEffect(() => {
    if (ms == null) {
      setRemaining(0);
      return;
    }
    const startedAt = Date.now();
    setRemaining(ms);
    const id = window.setInterval(() => {
      const left = ms - (Date.now() - startedAt);
      setRemaining(Math.max(0, left));
      if (left <= 0) window.clearInterval(id);
    }, 120);
    return () => window.clearInterval(id);
  }, [ms]);

  return remaining;
}

/**
 * Collapses bursts of native events into one refresh. The old UI re-listed every peer on
 * every connection event, which is what made the list flicker during a reconnect storm.
 */
export function useCoalescedCallback(fn: () => void, delay = 60) {
  const timer = useRef<number | null>(null);
  const latest = useRef(fn);
  latest.current = fn;

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  return () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => latest.current(), delay);
  };
}

/** Gives the whole app one shared, slow tick for countdown labels. */
export function useTicker(intervalMs = 500): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return tick;
}
