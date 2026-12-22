import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/api";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { GuestOnly, RequireAuth } from "@/features/auth/guards";
import { AppShell } from "@/components/AppShell";
import { LandingPage } from "@/pages/LandingPage";
import "@/styles/index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Client errors (404, 401, validation) won't fix themselves on retry.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

const router = createBrowserRouter([
  { path: "/", element: <LandingPage /> },
  {
    element: <GuestOnly />,
    children: [
      { path: "/login", lazy: () => import("@/pages/AuthPages").then((m) => ({ Component: m.LoginPage })) },
      { path: "/register", lazy: () => import("@/pages/AuthPages").then((m) => ({ Component: m.RegisterPage })) },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: "/dashboard", lazy: () => import("@/pages/DashboardPage").then((m) => ({ Component: m.DashboardPage })) },
          { path: "/analyze", lazy: () => import("@/pages/AnalyzePage").then((m) => ({ Component: m.AnalyzePage })) },
          { path: "/analyses/:id", lazy: () => import("@/pages/AnalysisPage").then((m) => ({ Component: m.AnalysisPage })) },
          { path: "/playlists", lazy: () => import("@/pages/PlaylistsPage").then((m) => ({ Component: m.PlaylistsPage })) },
          { path: "/playlists/new", lazy: () => import("@/pages/NewPlaylistPage").then((m) => ({ Component: m.NewPlaylistPage })) },
          { path: "/playlists/:id", lazy: () => import("@/pages/PlaylistPage").then((m) => ({ Component: m.PlaylistPage })) },
          { path: "/history", lazy: () => import("@/pages/HistoryPage").then((m) => ({ Component: m.HistoryPage })) },
          { path: "/settings", lazy: () => import("@/pages/SettingsPage").then((m) => ({ Component: m.SettingsPage })) },
        ],
      },
    ],
  },
  { path: "*", lazy: () => import("@/pages/SettingsPage").then((m) => ({ Component: m.NotFoundPage })) },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
