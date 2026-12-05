"use client";

import { treaty } from "@elysiajs/eden";
import { useEffect, useRef, useState } from "react";
import type { App } from "@apm/api";

/** Typed client for the Elysia API. In the browser, /api is proxied by Next. */
export const api = treaty<App>(typeof window === "undefined" ? (process.env.API_URL ?? "http://localhost:4000") : window.location.origin).api;

type Result<T> = { data: T; error: null } | { data: null; error: unknown };

function messageOf(error: unknown): string {
  const v = (error as { value?: { message?: string } } | null)?.value;
  return v?.message ?? "The server could not load this. Check that the API is running on port 4000.";
}

/**
 * Minimal fetch hook keyed by a string. Refetches when the key changes,
 * and polls every 800 ms while `poll(data)` returns true.
 */
export function useApi<T>(key: string, load: () => Promise<Result<T>>, poll?: (data: T) => boolean) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key: "", data: null, error: null });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let live = true;
    loadRef
      .current()
      .then((res) => {
        if (!live) return;
        if (res.error || res.data === null) setState((s) => ({ key, data: s.key === key ? s.data : null, error: messageOf(res.error) }));
        else setState({ key, data: res.data as T, error: null });
      })
      .catch(() => live && setState({ key, data: null, error: "Cannot reach the API. Start it with `bun run api`." }));
    return () => {
      live = false;
    };
  }, [key, tick]);

  const current = state.key === key ? state : { data: null, error: null };
  const shouldPoll = current.data !== null && !!poll?.(current.data);
  useEffect(() => {
    if (!shouldPoll) return;
    const t = setInterval(() => setTick((x) => x + 1), 800);
    return () => clearInterval(t);
  }, [shouldPoll]);

  return { data: current.data, error: current.error, reload: () => setTick((x) => x + 1) };
}
