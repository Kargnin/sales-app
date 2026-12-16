import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      networkMode: "always",
      retry: false,
    },
    // Attempt once and surface the network failure. Never enqueue a write.
    mutations: { networkMode: "always", retry: false },
  },
});
