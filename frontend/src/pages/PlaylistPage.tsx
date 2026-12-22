import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ApiError, errorMessage, type PlaylistTrack } from "@/api";
import { Alert, Button, ButtonLink, ConfirmDialog, Panel, Spinner } from "@/components/ui";
import { uploadTracks, useCorrectGenre, useDeletePlaylist, usePlaylist } from "@/features/playlists/queries";
import { useUploads } from "@/features/playlists/uploads";
import { failureReason } from "@/lib/failureReasons";
import { formatPercent } from "@/lib/format";
import { GENRES, genreLabel, type Genre } from "@/lib/genres";
import { filedGenre, safeFilename, sortTracks, toM3u } from "@/lib/tracks";

function downloadM3u(playlistName: string, genre: Genre, tracks: PlaylistTrack[]) {
  const url = URL.createObjectURL(new Blob([toM3u(tracks)], { type: "audio/x-mpegurl;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeFilename(`${playlistName} - ${genreLabel(genre)}`)}.m3u8`;
  a.click();
  URL.revokeObjectURL(url);
}

export function PlaylistPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: p, isPending, error, working } = usePlaylist(id);
  const uploads = useUploads(id);
  const correct = useCorrectGenre();
  const del = useDeletePlaylist();
  const [confirming, setConfirming] = useState(false);

  if (isPending) return <Spinner label="Loading playlist" />;
  // A failed refresh while sorting keeps showing the last good data.
  if (!p) {
    const notFound = error instanceof ApiError && error.code === "NOT_FOUND";
    return (
      <Panel className="py-12 text-center">
        <h1 className="type-heading text-2xl">{notFound ? "Playlist not found" : "This playlist didn't load"}</h1>
        <p className="mx-auto mt-2 max-w-[44ch] text-graphite">{errorMessage(error)}</p>
        <ButtonLink to="/playlists" variant="secondary" className="mt-6">Go to playlists</ButtonLink>
      </Panel>
    );
  }

  const { genres, unsure, failed, waiting } = sortTracks(p.tracks);
  const notSent = uploads?.active ? uploads.total - uploads.finished : 0;
  const total = p.counts.total + notSent;
  const done = p.counts.completed + p.counts.failed;
  const move = (track: PlaylistTrack, genre: Genre | null) => correct.mutate({ id: track.id, genre });
  const row = (t: PlaylistTrack) => (
    <TrackRow key={t.id} track={t} busy={correct.isPending && correct.variables?.id === t.id} onMove={(g) => move(t, g)} />
  );

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-graphite">
        <Link to="/playlists" className="underline decoration-rule underline-offset-4 hover:text-ink hover:decoration-ink">Playlists</Link>
        <span aria-hidden className="mx-2">/</span>
        <span dir="auto" className="text-ink">{p.name}</span>
      </nav>

      <header className="mb-8">
        <h1 className="type-heading truncate py-1 text-3xl leading-snug sm:text-4xl sm:leading-snug" title={p.name}><bdi>{p.name}</bdi></h1>
        {working ? (
          <div className="mt-4">
            <p className="text-graphite tabular">
              {done} of {total} songs sorted.
              {notSent > 0 ? " Keep this tab open until every song is uploaded." : " You can leave this page; sorting continues."}
            </p>
            <div
              role="progressbar"
              aria-label="Songs sorted"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              className="mt-3 h-2.5 overflow-hidden rounded-r-[4px] bg-quiet"
            >
              <div className="h-full rounded-r-[4px] bg-ink transition-[width] duration-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
            </div>
          </div>
        ) : (
          <p className="mt-3 text-graphite tabular">{summaryLine(p.counts)}</p>
        )}
      </header>

      <div className="grid gap-6">
        {error && <Alert>The latest progress didn't load. {errorMessage(error)}</Alert>}
        {correct.error && <Alert>{errorMessage(correct.error)}</Alert>}
        {uploads && uploads.failed.length > 0 && (
          <Alert>
            <p className="font-semibold">
              {uploads.failed.length} {uploads.failed.length === 1 ? "song wasn't" : "songs weren't"} uploaded
            </p>
            <ul className="mt-1 grid gap-1">
              {uploads.failed.map(({ track, message }) => (
                <li key={track.path}><span dir="auto">{track.file.name}</span>: {message}</li>
              ))}
            </ul>
            {!uploads.active && (
              <Button variant="secondary" className="mt-3" onClick={() => uploadTracks(id, uploads.failed.map((f) => f.track))}>
                Upload again
              </Button>
            )}
          </Alert>
        )}

        {p.counts.total === 0 && !uploads && (
          <Panel className="py-12 text-center">
            <h2 className="type-heading text-2xl">No songs in this playlist</h2>
            <ButtonLink to="/playlists/new" className="mt-6">Sort a new playlist</ButtonLink>
          </Panel>
        )}

        {unsure.length > 0 && (
          <Group
            title="Not sure"
            count={unsure.length}
            note="The model wasn't confident enough to file these. Its best guess is shown; pick a genre to file each song."
          >
            {unsure.map(row)}
          </Group>
        )}

        {genres.map(({ genre, tracks }) => (
          <Group
            key={genre}
            title={genreLabel(genre)}
            count={tracks.length}
            action={
              <Button
                variant="secondary"
                disabled={working}
                title={working ? "Available when every song is sorted" : undefined}
                aria-label={`Download the ${genreLabel(genre)} playlist file`}
                onClick={() => downloadM3u(p.name, genre, tracks)}
              >
                Download playlist file
              </Button>
            }
          >
            {tracks.map(row)}
          </Group>
        ))}

        {waiting.length > 0 && (
          <Group title="Waiting" count={waiting.length}>
            {waiting.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 border-b border-rule py-2.5 text-sm last:border-0">
                <span dir="auto" className="min-w-0 truncate">{t.originalFilename}</span>
                <span className="shrink-0 text-graphite">{t.status === "processing" ? "Listening" : "Waiting"}</span>
              </li>
            ))}
          </Group>
        )}

        {failed.length > 0 && (
          <Group title="Couldn't be analyzed" count={failed.length}>
            {failed.map((t) => (
              <li key={t.id} className="border-b border-rule py-2.5 text-sm last:border-0">
                <p className="truncate font-medium"><bdi>{t.originalFilename}</bdi></p>
                <p className="text-graphite">{failureReason(t.errorCode)}</p>
              </li>
            ))}
          </Group>
        )}
      </div>

      {genres.length > 0 && (
        <p className="mt-6 max-w-[70ch] text-sm text-graphite">
          Save a playlist file in the same folder as your songs, then open it in a player such as VLC. It lists the songs; it
          doesn't contain the audio.
        </p>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-6">
        <ButtonLink to="/playlists/new" variant="secondary">Sort another playlist</ButtonLink>
        <Button variant="danger" onClick={() => setConfirming(true)}>Delete playlist</Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Delete this playlist?"
        body={
          <>
            <p>
              <span dir="auto" className="font-semibold text-ink">{p.name}</span> and the results for its songs will be removed,
              also from your history and statistics. The songs on your device aren't touched. This can't be undone.
            </p>
            {del.error && <div className="mt-3"><Alert>{errorMessage(del.error)}</Alert></div>}
          </>
        }
        confirmLabel="Delete playlist"
        busy={del.isPending}
        onConfirm={() => del.mutate(id, { onSuccess: () => navigate("/playlists", { replace: true }) })}
        onCancel={() => {
          del.reset();
          setConfirming(false);
        }}
      />
    </>
  );
}

function summaryLine(c: { completed: number; unsure: number; failed: number }): string {
  const parts = [`${c.completed - c.unsure} sorted by genre`];
  if (c.unsure > 0) parts.push(`${c.unsure} for you to decide`);
  if (c.failed > 0) parts.push(`${c.failed} couldn't be analyzed`);
  return `${parts.join(", ")}.`;
}

function Group({ title, count, note, action, children }: { title: string; count: number; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-heading text-xl">
          {title} <span className="ml-1 text-base font-normal text-graphite tabular">{count}</span>
        </h2>
        {action}
      </div>
      {note && <p className="mt-2 max-w-[70ch] text-sm text-graphite">{note}</p>}
      <ul className="mt-3">{children}</ul>
    </Panel>
  );
}

function TrackRow({ track: t, busy, onMove }: { track: PlaylistTrack; busy: boolean; onMove(genre: Genre | null): void }) {
  const moved = t.correctedGenre !== null && t.correctedGenre !== t.predictedGenre;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule py-2.5 text-sm last:border-0">
      <Link
        to={`/analyses/${t.id}`}
        className="min-w-0 flex-1 basis-48 truncate font-medium underline decoration-transparent underline-offset-4 hover:decoration-ink"
        title={t.sourcePath ?? t.originalFilename}
      >
        <bdi>{t.originalFilename}</bdi>
      </Link>
      <span className="text-graphite tabular">
        {moved ? "Model said " : t.unsure ? "Best guess " : ""}
        {(moved || t.unsure) && t.predictedGenre ? `${genreLabel(t.predictedGenre)}, ` : ""}
        {formatPercent(t.topConfidence ?? 0)}
      </span>
      <select
        aria-label={`Genre for ${t.originalFilename}`}
        className="rounded-[var(--radius-control)] border border-rule bg-panel px-2 py-1.5 focus:border-ink disabled:opacity-60"
        disabled={busy}
        value={t.unsure ? "" : (filedGenre(t) ?? "")}
        onChange={(e) => onMove(e.target.value === "reset" ? null : (e.target.value as Genre))}
      >
        {t.unsure && <option value="" disabled>Pick a genre</option>}
        {GENRES.map((g) => (
          <option key={g} value={g}>{genreLabel(g)}</option>
        ))}
        {t.correctedGenre !== null && <option value="reset">Undo my choice</option>}
      </select>
    </li>
  );
}
