import { useEffect, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import { errorMessage } from "@/api";
import { ListeningStrip } from "@/components/SliceStrip";
import { Alert, Button, PageHeader, Panel } from "@/components/ui";
import { useCreateAnalysis } from "@/features/analyses/queries";
import { probeDuration, readHead } from "@/lib/audio";
import { config } from "@/lib/config";
import { formatBytes, formatDuration } from "@/lib/format";
import { ACCEPT_ATTR, SUPPORTED_FORMATS, checkDuration, checkFile } from "@/lib/uploadValidation";

interface Picked {
  file: File;
  /** null when this browser can't decode the format; the server will check it. */
  durationSec: number | null;
}

export function AnalyzePage() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [checking, setChecking] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const create = useCreateAnalysis();

  useEffect(() => () => abortRef.current?.abort(), []);

  async function pick(file: File | undefined) {
    if (!file) return;
    create.reset();
    setPicked(null);
    setFileError(null);
    setChecking(true);
    try {
      const check = checkFile(file, await readHead(file), { maxBytes: config.maxUploadBytes });
      if (!check.ok) return setFileError(check.message);
      const durationSec = await probeDuration(file);
      if (durationSec !== null) {
        const err = checkDuration(durationSec, { minSec: config.minDurationSec, maxSec: config.maxDurationSec });
        if (err) return setFileError(err);
      }
      setPicked({ file, durationSec });
    } finally {
      setChecking(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void pick(e.dataTransfer.files[0]);
  }

  function analyze() {
    if (!picked) return;
    abortRef.current = new AbortController();
    create.mutate(
      { file: picked.file, signal: abortRef.current.signal },
      { onSuccess: (a) => navigate(`/analyses/${a.id}`, { state: { fresh: true } }) },
    );
  }

  function cancel() {
    abortRef.current?.abort();
    create.reset();
  }

  const formats = SUPPORTED_FORMATS.map((f) => f.label).join(", ");
  const slices = picked?.durationSec ? Math.floor(picked.durationSec / config.sliceSec) : null;

  if (create.isPending && picked) {
    return (
      <>
        <PageHeader title="Listening" />
        <Panel>
          <p className="font-semibold">{picked.file.name}</p>
          <p className="mt-1 text-sm text-graphite" role="status">
            {slices ? `Classifying ${slices} slices of 3 seconds.` : "Classifying the track in 3-second slices."} This
            usually takes a few seconds.
          </p>
          <div className="mt-6">
            <ListeningStrip count={Math.min(Math.max(slices ?? 10, 6), 30)} />
          </div>
          <Button variant="secondary" className="mt-6" onClick={cancel}>
            Cancel
          </Button>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Analyze a track" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`grid place-items-center rounded-[var(--radius-control)] border-2 border-dashed px-6 py-14 text-center transition-colors sm:py-20 ${
              dragging ? "border-label bg-label-soft" : "border-rule"
            }`}
          >
            <p className="type-heading text-xl">Drop an audio file here</p>
            <p className="mt-2 text-sm text-graphite">or</p>
            <Button variant="secondary" className="mt-2" onClick={() => inputRef.current?.click()} disabled={checking}>
              {checking ? "Checking file" : "Choose a file"}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTR}
              className="sr-only"
              tabIndex={-1}
              aria-label="Audio file"
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </div>

          <div className="mt-5 grid gap-4" aria-live="polite">
            {fileError && <Alert>{fileError}</Alert>}
            {create.error && <Alert>{errorMessage(create.error)}</Alert>}

            {picked && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-control)] bg-paper px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold" title={picked.file.name}>
                    {picked.file.name}
                  </p>
                  <p className="text-sm text-graphite tabular">
                    {formatBytes(picked.file.size)}
                    {picked.durationSec !== null
                      ? `, ${formatDuration(picked.durationSec)} long, ${slices} slices`
                      : ", length will be checked on upload"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setPicked(null)}>
                    Remove
                  </Button>
                  <Button onClick={analyze}>Analyze track</Button>
                </div>
              </div>
            )}
          </div>
        </Panel>

        <aside className="text-sm">
          <h2 className="font-semibold">What you can upload</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-graphite">
            <dt className="text-ink">Formats</dt>
            <dd>{formats}</dd>
            <dt className="text-ink">File size</dt>
            <dd>Up to {formatBytes(config.maxUploadBytes)}</dd>
            <dt className="text-ink">Length</dt>
            <dd>
              {config.minDurationSec} seconds to {formatDuration(config.maxDurationSec)}
            </dd>
          </dl>
          <p className="mt-5 max-w-[40ch] text-graphite">
            A 30-second excerpt from the middle of a song gives the most representative result. Intros and outros often
            sound like a different genre.
          </p>
        </aside>
      </div>
    </>
  );
}
