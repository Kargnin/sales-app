import { useCallback, useEffect, useState } from "react";

// Only keep recent positions, not page contents. The first page remains
// reachable even when the oldest cursor has been discarded.
const historyLimit = 24;

export function useCursorPages() {
  const [history, setHistory] = useState<string[]>([]);
  const cursor = history.at(-1);
  const reset = useCallback(() => setHistory([]), []);
  return {
    position: cursor ? { cursor } : { page: 1 },
    cursor,
    historySize: history.length,
    next: (token: string) =>
      setHistory([...history.slice(1 - historyLimit), token]),
    previous: () => setHistory(history.slice(0, -1)),
    reset,
  };
}

export function useListSearch(reset: () => void) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (input.trim() === search) return;
    const timer = setTimeout(() => {
      reset();
      setSearch(input.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [input, search, reset]);
  return { input, setInput, search };
}
