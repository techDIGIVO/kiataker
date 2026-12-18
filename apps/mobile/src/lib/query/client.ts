/**
 * React Query client. Sensible defaults for a mobile companion: cache read
 * models briefly, retry transient failures but never an auth failure (that is
 * handled by the API client's refresh/sign-out), and keep data while refetching
 * so screens never flash empty on a pull-to-refresh.
 */
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.isAuth || error.status >= 400)) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: false,
    },
  },
});
