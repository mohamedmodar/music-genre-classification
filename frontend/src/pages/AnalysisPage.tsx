import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ApiError, errorMessage } from "@/api";
import { BarList } from "@/components/BarList";
import { SliceStrip } from "@/components/SliceStrip";
import { Alert, Button, ButtonLink, ConfirmDialog, Panel, Spinner } from "@/components/ui";
import { useAnalysis, useDeleteAnalysis } from "@/features/analyses/queries";
import { failureReason } from "@/lib/failureReasons";
import { genreLabel } from "@/lib/genres";
import { formatBytes, formatDateTime, formatDuration, formatPercent } from "@/lib/format";

/** Serves as both the post-upload result and the analysis details view. */
export function AnalysisPage() {
  const { id = "" } = useParams();
  const fresh = (useLocation().state as { fresh?: boolean } | null)?.fresh === true;
  const navigate = useNavigate();
  const { data: a, isPending, error } = useAnalysis(id);
  const del = useDeleteAnalysis();
  const [confirming, setConfirming] = useState(false);

  if (isPending) return <Spinner label="Loading analysis" />;

  if (error) {
    const notFound = error instanceof ApiError && error.code === "NOT_FOUND";
    return (
      <Panel className="py-12 text-center">
        <h1 className="type-heading text-2xl">{notFound ? "Analysis not found" : "This analysis didn't load"}</h1>
        <p className="mx-auto mt-2 max-w-[44ch] text-graphite">{errorMessage(error)}</p>
        <ButtonLink to="/history" variant="secondary" className="mt-6">Go to history</ButtonLink>
      </Panel>
    );
  }

  const winner = a.predictedGenre;
  const agreeing = a.segments.filter((s) => s.genre === winner).length;

  const backTo = a.playlistId ? `/playlists/${a.playlistId}` : "/history";
  const isExcerpt = (a.segments[0]?.startSec ?? 0) > 0;

  function confirmDelete() {
    del.mutate(id, { onSuccess: () => navigate(backTo, { replace: true }) });
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-graphite">
        <Link to={backTo} className="underline decoration-rule underline-offset-4 hover:text-ink hover:decoration-ink">
          {a.playlistId ? "Playlist" : "History"}
        </Link>
        <span aria-hidden className="mx-2">/</span>
        <span className="text-ink">{a.originalFilename}</span>
      </nav>

      {fresh && a.status === "completed" && (
        <div className="mb-6">
          <Alert tone="info">Analysis complete. It's saved in your history.</Alert>
        </div>
      )}

      <header className="mb-8">
        <p className="truncate text-graphite" title={a.originalFilename}>{a.originalFilename}</p>
        {a.status === "completed" && winner ? (
          <>
            <h1 className="type-display mt-1 text-5xl text-label sm:text-[5.5rem] sm:leading-none">{genreLabel(winner)}</h1>
            <p className="mt-3 text-graphite tabular">
              {formatPercent(a.topConfidence ?? 0)} average score, {agreeing} of {a.segments.length} slices agree
            </p>
            {a.correctedGenre && a.correctedGenre !== winner && (
              <p className="mt-2 font-semibold">You filed this track under {genreLabel(a.correctedGenre)}.</p>
            )}
          </>
        ) : a.status === "failed" ? (
          <>
            <h1 className="type-heading mt-1 text-3xl">This track couldn't be analyzed</h1>
            <p className="mt-3 max-w-[60ch] text-graphite">{failureReason(a.errorCode)}</p>
          </>
        ) : (
          <h1 className="type-heading mt-1 text-3xl">{a.status === "queued" ? "Waiting to be analyzed" : "Still analyzing"}</h1>
        )}
      </header>

      {a.status === "completed" && winner && (
        <div className="grid gap-6">
          <Panel>
            <h2 className="type-heading text-lg">Slice by slice</h2>
            <p className="mt-1 mb-6 text-sm text-graphite">
              Each bar is 3 seconds of the track, printed with the genre that slice sounded most like.
              {isExcerpt && " Playlist tracks are judged on 30 seconds from the middle."}
            </p>
            <SliceStrip segments={a.segments} winner={winner} durationSec={a.durationSec ?? 0} reveal={fresh} />
          </Panel>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel>
              <h2 className="type-heading text-lg">Confidence by genre</h2>
              <p className="mt-1 text-sm text-graphite">
                The model's score for each genre, averaged over all slices. Scores aren't calibrated probabilities.
              </p>
              <div className="mt-4">
                <BarList
                  caption="Average score for each genre"
                  max={1}
                  highlightKey={winner}
                  rows={a.predictions.map((p) => ({
                    key: p.genre,
                    label: genreLabel(p.genre),
                    value: p.confidence,
                    display: formatPercent(p.confidence),
                  }))}
                />
              </div>
            </Panel>

            <Panel className="content-start">
              <h2 className="type-heading text-lg">Details</h2>
              <Metadata a={a} />
            </Panel>
          </div>
        </div>
      )}

      {a.status !== "completed" && (
        <Panel>
          <Metadata a={a} />
        </Panel>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-6">
        <ButtonLink to="/analyze" variant="secondary">Analyze another track</ButtonLink>
        <Button variant="danger" onClick={() => setConfirming(true)}>Delete analysis</Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Delete this analysis?"
        body={
          <>
            <p>
              The result for <span className="font-semibold text-ink">{a.originalFilename}</span> will be removed from your
              history and statistics. This can't be undone.
            </p>
            {del.error && <div className="mt-3"><Alert>{errorMessage(del.error)}</Alert></div>}
          </>
        }
        confirmLabel="Delete analysis"
        busy={del.isPending}
        onConfirm={confirmDelete}
        onCancel={() => {
          del.reset();
          setConfirming(false);
        }}
      />
    </>
  );
}

function Metadata({ a }: { a: NonNullable<ReturnType<typeof useAnalysis>["data"]> }) {
  const rows: [string, string][] = [
    ["File", a.originalFilename],
    ["Size", formatBytes(a.fileSize)],
    ["Length", formatDuration(a.durationSec)],
    ...(a.status === "completed" ? [["Slices", `${a.segments.length} × 3 seconds`] as [string, string]] : []),
    ["Analyzed", formatDateTime(a.createdAt)],
    ["Model", a.modelVersion ?? "–"],
  ];
  return (
    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-graphite">{k}</dt>
          <dd className="truncate tabular" title={v}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
