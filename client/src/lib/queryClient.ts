import { QueryCache, QueryClient } from "@tanstack/react-query";

// Inactive queries expire by age. Also cap bursts of searches and navigation
// without evicting a mounted screen or interrupting a request.
const maxQueries = 32;
const cache = new QueryCache();
cache.subscribe((event) => {
  if (
    event.type !== "observerRemoved" &&
    !(event.type === "updated" && event.query.state.fetchStatus === "idle")
  )
    return;
  const entries = cache.getAll();
  if (entries.length <= maxQueries) return;
  const oldest = entries
    .filter((q) => !q.getObserversCount() && q.state.fetchStatus === "idle")
    .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt);
  for (const entry of oldest.slice(0, entries.length - maxQueries)) {
    cache.remove(entry);
  }
});

export const queryClient = new QueryClient({
  queryCache: cache,
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      networkMode: "always",
      refetchOnReconnect: "always",
      retry: false,
    },
    // Attempt once and surface the network failure. Never enqueue a write.
    mutations: { networkMode: "always", retry: false },
  },
});
