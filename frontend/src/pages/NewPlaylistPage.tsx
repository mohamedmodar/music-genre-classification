import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { errorMessage } from "@/api";
import { Alert, Button, Field, PageHeader, Panel } from "@/components/ui";
import { addPicked, fromDrop, fromInput, type PickedTrack, type PickResult } from "@/features/playlists/pickFiles";
import { useCreatePlaylist } from "@/features/playlists/queries";
import { config } from "@/lib/config";
import { formatBytes, formatDuration } from "@/lib/format";
import { ACCEPT_ATTR, SUPPORTED_FORMATS } from "@/lib/uploadValidation";

const LIMITS = { maxBytes: config.maxUploadBytes, maxTracks: config.maxPlaylistTracks };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function NewPlaylistPage() {
  const navigate = useNavigate();
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string>();
  const [picked, setPicked] = useState<PickResult>({ tracks: [], rejected: [], skipped: 0, overLimit: 0 });
  const [checking, setChecking] = useState(false);
  const [readError, setReadError] = useState(false);
  const [dragging, setDragging] = useState(false);
  const create = useCreatePlaylist();
  const { tracks, rejected, skipped, overLimit } = picked;

  async function add(incoming: PickedTrack[] | Promise<PickedTrack[]>) {
    setChecking(true);
    setReadError(false);
    try {
      setPicked(await addPicked(tracks, await incoming, LIMITS));
    } catch {
      setReadError(true);
    } finally {
      setChecking(false);
    }
  }

  function onPick(input: HTMLInputElement) {
    const files = input.files ? fromInput(input.files) : [];
    input.value = ""; // lets the same files be picked again after removing them
    if (files.length > 0) void add(files);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!checking) void add(fromDrop(e.dataTransfer));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setNameError("Give the playlist a name.");
    create.mutate({ name: name.trim(), tracks }, { onSuccess: (p) => navigate(`/playlists/${p.id}`) });
  }

  return (
    <>
      <PageHeader title="Sort a playlist" />
      <form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel>
          <Field
            label="Playlist name"
            name="playlist-name"
            dir="auto"
            maxLength={100}
            value={name}
            error={nameError}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(undefined);
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`mt-6 grid place-items-center rounded-[var(--radius-control)] border-2 border-dashed px-6 py-12 text-center transition-colors ${
              dragging ? "border-label bg-label-soft" : "border-rule"
            }`}
          >
            <p className="type-heading text-xl">Drop songs or a folder here</p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Button type="button" variant="secondary" disabled={checking} onClick={() => filesRef.current?.click()}>
                Choose songs
              </Button>
              <Button type="button" variant="secondary" disabled={checking} onClick={() => folderRef.current?.click()}>
                Choose a folder
              </Button>
            </div>
            <input ref={filesRef} type="file" multiple accept={ACCEPT_ATTR} className="sr-only" tabIndex={-1} aria-label="Songs" onChange={(e) => onPick(e.target)} />
            <input ref={folderRef} type="file" multiple {...{ webkitdirectory: "" }} className="sr-only" tabIndex={-1} aria-label="Folder of songs" onChange={(e) => onPick(e.target)} />
          </div>

          <div className="mt-5 grid gap-4" aria-live="polite">
            {checking && <p className="text-sm text-graphite">Checking files.</p>}
            {readError && <Alert>Some of those files couldn't be read. Check that they still exist and try again.</Alert>}
            {create.error && <Alert>{errorMessage(create.error)}</Alert>}
            {overLimit > 0 && (
              <Alert tone="info">
                A playlist holds {config.maxPlaylistTracks} songs, so {plural(overLimit, "song was", "songs were")} left out. Sort the rest in another playlist.
              </Alert>
            )}
            {skipped > 0 && <p className="text-sm text-graphite">{plural(skipped, "file isn't", "files aren't")} supported audio and will be skipped.</p>}
            {rejected.length > 0 && (
              <Alert>
                <ul className="grid gap-1">
                  {rejected.map((r) => (
                    <li key={r.name}>
                      <span dir="auto" className="font-semibold">{r.name}</span>: {r.message}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
          </div>

          {tracks.length > 0 && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-semibold tabular">
                  {plural(tracks.length, "song")}, {formatBytes(tracks.reduce((n, t) => n + t.file.size, 0))}
                </h2>
                <Button type="button" variant="ghost" onClick={() => setPicked({ tracks: [], rejected: [], skipped: 0, overLimit: 0 })}>
                  Clear all
                </Button>
              </div>
              <ul className="mt-2 max-h-72 overflow-auto rounded-[var(--radius-control)] border border-rule text-sm">
                {tracks.map((t, i) => (
                  <li key={`${t.path}-${t.file.size}`} className="flex items-center justify-between gap-3 border-b border-rule px-3 py-1.5 last:border-0">
                    <span dir="auto" className="min-w-0 truncate" title={t.path}>{t.file.name}</span>
                    <button
                      type="button"
                      className="shrink-0 px-2 py-1 text-graphite hover:text-ink"
                      aria-label={`Remove ${t.file.name}`}
                      onClick={() => setPicked({ ...picked, tracks: tracks.filter((_, k) => k !== i) })}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Button type="submit" className="mt-6" disabled={tracks.length === 0 || checking || create.isPending}>
            {tracks.length > 0 ? `Sort ${plural(tracks.length, "song")}` : "Sort songs"}
          </Button>
        </Panel>

        <aside className="text-sm">
          <h2 className="font-semibold">What you can upload</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-graphite">
            <dt className="text-ink">Songs</dt>
            <dd>Up to {config.maxPlaylistTracks} per playlist</dd>
            <dt className="text-ink">Formats</dt>
            <dd>{SUPPORTED_FORMATS.map((f) => f.label).join(", ")}</dd>
            <dt className="text-ink">Each song</dt>
            <dd>
              Up to {formatBytes(config.maxUploadBytes)} and {formatDuration(config.maxDurationSec)}
            </dd>
          </dl>
          <h2 className="mt-6 font-semibold">How sorting works</h2>
          <p className="mt-2 max-w-[40ch] text-graphite">
            TuneTag listens to 30 seconds from the middle of each song. It knows ten genres, so music outside them, such as
            Arabic pop or techno, is still filed under the closest one. Songs it can't place with enough confidence go under
            "Not sure" for you to decide.
          </p>
          <p className="mt-3 max-w-[40ch] text-graphite">Your audio is deleted as soon as each song is sorted.</p>
        </aside>
      </form>
    </>
  );
}
