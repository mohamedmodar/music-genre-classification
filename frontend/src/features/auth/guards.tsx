import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./AuthProvider";

function Pending() {
  return <div className="min-h-dvh grid place-items-center text-graphite" role="status">Loading your library</div>;
}

export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "loading") return <Pending />;
  if (state.status === "signedOut") return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Login/register pages. */
export function GuestOnly() {
  const { state } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;
  if (state.status === "loading") return <Pending />;
  // The single place that redirects after login/register, back to where the user was headed.
  if (state.status === "signedIn") return <Navigate to={from ?? "/dashboard"} replace />;
  return <Outlet />;
}
