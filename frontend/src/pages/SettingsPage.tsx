import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button, PageHeader, Panel } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { formatDate } from "@/lib/format";

export function SettingsPage() {
  const { state, logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const user = state.user;

  async function signOut() {
    setBusy(true);
    // Leave the protected area first; otherwise the route guard sees the signed-out state
    // and redirects to /login before we can go to the landing page.
    navigate("/", { replace: true });
    await logout();
  }

  return (
    <>
      <PageHeader title="Account" />
      <Panel className="max-w-xl">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-3 text-sm">
          <dt className="text-graphite">Email</dt>
          <dd className="truncate font-semibold">{user?.email}</dd>
          <dt className="text-graphite">Member since</dt>
          <dd>{user ? formatDate(user.createdAt) : ""}</dd>
        </dl>
        <div className="mt-8 border-t border-rule pt-6">
          <Button variant="secondary" onClick={signOut} disabled={busy}>
            {busy ? "Logging out" : "Log out"}
          </Button>
        </div>
      </Panel>
    </>
  );
}

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-24">
      <h1 className="type-heading text-3xl">Page not found</h1>
      <p className="mt-3 text-graphite">There's nothing at this address. Check the link, or start from the dashboard.</p>
      <Link to="/dashboard" className="mt-6 inline-block font-semibold underline decoration-rule underline-offset-4 hover:decoration-ink">
        Go to the dashboard
      </Link>
    </div>
  );
}
