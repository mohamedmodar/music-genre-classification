import { Link, useSearchParams } from "react-router";
import { errorMessage, type PlaylistSummary } from "@/api";
import { Alert, Button, ButtonLink, PageHeader, Panel, Spinner } from "@/components/ui";
import { usePlaylists } from "@/features/playlists/queries";
import { formatDateTime } from "@/lib/format";

function progress({ counts: c }: PlaylistSummary): string {
  const pending = c.queued + c.processing;
  if (pending > 0) return `Sorting, ${c.total - pending} of ${c.total} done`;
  const parts = [`${c.completed - c.unsure} sorted`];
  if (c.unsure > 0) parts.push(`${c.unsure} not sure`);
  if (c.failed > 0) parts.push(`${c.failed} failed`);
  return c.total === 0 ? "Empty" : parts.join(", ");
}

export function PlaylistsPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const { data, isPending, error } = usePlaylists(page);

  return (
    <>
      <PageHeader title="Playlists">
        <ButtonLink to="/playlists/new">Sort a playlist</ButtonLink>
      </PageHeader>

      {isPending ? (
        <Spinner label="Loading playlists" />
      ) : error ? (
        <Alert>{errorMessage(error)}</Alert>
      ) : data.items.length === 0 ? (
        <Panel className="py-12 text-center">
          <h2 className="type-heading text-2xl">No playlists yet</h2>
          <p className="mx-auto mt-2 max-w-[46ch] text-graphite">
            Upload a batch of songs and TuneTag sorts them by genre. You can then download one playlist file per genre.
          </p>
          <ButtonLink to="/playlists/new" className="mt-6">Choose songs</ButtonLink>
        </Panel>
      ) : (
        <Panel>
          <ul>
            {data.items.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-rule py-4 first:pt-0 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <Link to={`/playlists/${p.id}`} className="block truncate font-semibold underline decoration-rule underline-offset-4 hover:decoration-ink">
                    <bdi>{p.name}</bdi>
                  </Link>
                  <p className="mt-1 text-sm text-graphite tabular">{progress(p)}</p>
                </div>
                <p className="text-sm text-graphite">{formatDateTime(p.createdAt)}</p>
              </li>
            ))}
          </ul>
          {data.meta.totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-5 flex items-center justify-between gap-3 text-sm">
              <p className="text-graphite tabular">Page {data.meta.page} of {data.meta.totalPages}</p>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })}>Previous</Button>
                <Button variant="secondary" disabled={page >= data.meta.totalPages} onClick={() => setParams({ page: String(page + 1) })}>Next</Button>
              </div>
            </nav>
          )}
        </Panel>
      )}
    </>
  );
}
