import { useSearchParams } from "react-router";
import { errorMessage, type AnalysisSort } from "@/api";
import { AnalysisTable } from "@/components/AnalysisTable";
import { Alert, Button, ButtonLink, PageHeader, Panel, Spinner } from "@/components/ui";
import { useAnalysisList } from "@/features/analyses/queries";
import { GENRES, genreLabel, isGenre } from "@/lib/genres";

const PAGE_SIZE = 10;
const SORTS: { value: AnalysisSort; label: string }[] = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "confidence:desc", label: "Highest confidence" },
];

const selectCls =
  "mt-1.5 block w-full rounded-[var(--radius-control)] border border-rule bg-panel px-3 py-2 text-sm focus:border-ink sm:w-52";

export function HistoryPage() {
  // Filters live in the URL so a filtered view can be bookmarked and survives reloads.
  const [params, setParams] = useSearchParams();
  const genreParam = params.get("genre") ?? "";
  const genre = isGenre(genreParam) ? genreParam : undefined;
  const sortParam = params.get("sort") as AnalysisSort | null;
  const sort = SORTS.some((s) => s.value === sortParam) ? sortParam! : "createdAt:desc";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const { data, isPending, isFetching, error } = useAnalysisList({ page, pageSize: PAGE_SIZE, genre, sort });

  function update(next: Record<string, string | undefined>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  }

  const filtered = Boolean(genre);

  return (
    <>
      <PageHeader title="History" />

      <div className="mb-6 flex flex-wrap items-end gap-4">
        <label className="text-sm font-semibold">
          Genre
          <select className={selectCls} value={genre ?? ""} onChange={(e) => update({ genre: e.target.value || undefined, page: undefined })}>
            <option value="">All genres</option>
            {GENRES.map((g) => (
              <option key={g} value={g}>{genreLabel(g)}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Sort
          <select className={selectCls} value={sort} onChange={(e) => update({ sort: e.target.value, page: undefined })}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        {isFetching && !isPending && <Spinner label="Updating" />}
      </div>

      {isPending ? (
        <Spinner label="Loading history" />
      ) : error ? (
        <Alert>{errorMessage(error)}</Alert>
      ) : data.items.length === 0 ? (
        <Panel className="py-12 text-center">
          <h2 className="type-heading text-2xl">{filtered ? `No ${genreLabel(genre!)} tracks` : "No tracks yet"}</h2>
          <p className="mx-auto mt-2 max-w-[44ch] text-graphite">
            {filtered ? "None of your analyses were tagged with this genre. Try another genre or show all." : "Analyses you run will be listed here."}
          </p>
          {filtered ? (
            <Button variant="secondary" className="mt-6" onClick={() => update({ genre: undefined, page: undefined })}>
              Show all genres
            </Button>
          ) : (
            <ButtonLink to="/analyze" className="mt-6">Analyze a track</ButtonLink>
          )}
        </Panel>
      ) : (
        <Panel>
          <AnalysisTable rows={data.items} caption="Your analyses" />
          <nav aria-label="Pagination" className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-graphite tabular">
              {(data.meta.page - 1) * data.meta.pageSize + 1}–{Math.min(data.meta.page * data.meta.pageSize, data.meta.total)} of{" "}
              {data.meta.total}
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page >= data.meta.totalPages}
                onClick={() => update({ page: String(page + 1) })}
              >
                Next
              </Button>
            </div>
          </nav>
        </Panel>
      )}
    </>
  );
}
