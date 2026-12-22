import { Link } from "react-router";
import { errorMessage } from "@/api";
import { AnalysisTable } from "@/components/AnalysisTable";
import { BarList } from "@/components/BarList";
import { Alert, ButtonLink, PageHeader, Panel, Spinner } from "@/components/ui";
import { useStats } from "@/features/analyses/queries";
import { genreLabel } from "@/lib/genres";
import { formatDate } from "@/lib/format";

export function DashboardPage() {
  const { data, isPending, error } = useStats();

  return (
    <>
      <PageHeader title="Your library">
        <ButtonLink to="/analyze">Analyze a track</ButtonLink>
      </PageHeader>

      {isPending ? (
        <Spinner label="Loading your library" />
      ) : error ? (
        <Alert>{errorMessage(error)}</Alert>
      ) : data.totalAnalyses === 0 ? (
        <Panel className="py-12 text-center sm:py-16">
          <h2 className="type-heading text-2xl">No tracks yet</h2>
          <p className="mx-auto mt-2 max-w-[44ch] text-graphite">
            Upload your first clip and its genre, slice by slice, will show up here.
          </p>
          <ButtonLink to="/analyze" className="mt-6">Analyze a track</ButtonLink>
        </Panel>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="grid content-start gap-6">
            <Panel>
              <dl className="grid grid-cols-2 gap-6">
                <div>
                  <dt className="text-sm text-graphite">Tracks analyzed</dt>
                  <dd className="type-display mt-1 text-4xl tabular">{data.totalAnalyses}</dd>
                </div>
                <div>
                  <dt className="text-sm text-graphite">Most common tag</dt>
                  <dd className="type-display mt-1 truncate text-4xl text-label">
                    {data.topGenre ? genreLabel(data.topGenre.genre) : "–"}
                  </dd>
                  {data.topGenre && (
                    <dd className="mt-1 text-sm text-graphite tabular">
                      {data.topGenre.count} of {data.totalAnalyses} tracks
                    </dd>
                  )}
                </div>
              </dl>
            </Panel>

            <Panel>
              <h2 className="type-heading text-lg">Genres across your tracks</h2>
              <p className="mt-1 text-sm text-graphite">Number of tracks tagged with each genre.</p>
              <div className="mt-4">
                <BarList
                  caption="Number of your tracks tagged with each genre"
                  highlightKey={data.topGenre?.genre}
                  rows={[...data.genreDistribution]
                    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
                    .map((d) => ({ key: d.genre, label: genreLabel(d.genre), value: d.count, display: String(d.count) }))}
                />
              </div>
            </Panel>
          </div>

          <Panel className="content-start">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="type-heading text-lg">Recent tracks</h2>
              <Link to="/history" className="text-sm font-semibold underline decoration-rule underline-offset-4 hover:decoration-ink">
                See all history
              </Link>
            </div>
            {data.recent[0] && (
              <p className="mt-1 text-sm text-graphite">Last analysis on {formatDate(data.recent[0].createdAt)}.</p>
            )}
            <div className="mt-4">
              <AnalysisTable rows={data.recent} caption="Your five most recent analyses" />
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
