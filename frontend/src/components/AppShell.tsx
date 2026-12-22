import { Link, NavLink, Outlet } from "react-router";
import { config } from "@/lib/config";
import { useAuth } from "@/features/auth/AuthProvider";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 22 16" className="h-4 w-[22px]" aria-hidden>
        <rect x="0" y="3" width="3" height="13" rx="1" className="fill-muted" />
        <rect x="5" y="3" width="3" height="13" rx="1" className="fill-muted" />
        <rect x="10" y="0" width="3" height="16" rx="1" className="fill-label" />
        <rect x="15" y="3" width="3" height="13" rx="1" className="fill-muted" />
      </svg>
      <span className="type-heading text-lg">TuneTag</span>
    </span>
  );
}

/** Mock mode must never be mistaken for the real thing. */
export function DemoBanner() {
  if (config.apiMode !== "mock") return null;
  return (
    <div className="bg-ink px-4 py-2 text-center text-sm text-white">
      Demo mode: no model is running. Genres shown here are simulated in your browser, and your data stays on this device.
    </div>
  );
}

const navItems = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/analyze", label: "Analyze" },
  { to: "/playlists", label: "Playlists" },
  { to: "/history", label: "History" },
];

export function AppShell() {
  const { state } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <DemoBanner />
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-6">
          <Link to="/dashboard" aria-label="TuneTag dashboard">
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
            {navItems.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded-[var(--radius-control)] px-3 py-1.5 text-sm font-semibold transition-colors ${
                    isActive ? "bg-ink text-white" : "text-graphite hover:bg-ink/5 hover:text-ink"
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `ml-auto max-w-[14rem] truncate text-sm ${isActive ? "font-semibold text-ink" : "text-graphite hover:text-ink"}`
            }
            title="Account settings"
          >
            {state.user?.email}
          </NavLink>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <Outlet />
      </main>
    </div>
  );
}
