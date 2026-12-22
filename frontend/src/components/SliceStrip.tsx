import { useId, useState } from "react";
import type { Segment } from "@/api";
import { genreLabel } from "@/lib/genres";
import { formatDuration, formatPercent } from "@/lib/format";

interface Props {
  segments: Pick<Segment, "index" | "startSec" | "endSec" | "genre" | "confidence">[];
  /** Slices that agree with this genre are printed in the label colour. */
  winner: string | null;
  durationSec: number;
  size?: "hero" | "regular";
  /** Plays the one-off reveal when the strip first appears. */
  reveal?: boolean;
  caption?: string;
}

/** Above this many slices the spines are too narrow to print a genre name inside. */
const LABEL_LIMIT = 30;

/**
 * The track drawn as a row of record-bin spines, one per 3-second slice,
 * each printed with the genre that slice was classified as.
 */
export function SliceStrip({ segments, winner, durationSec, size = "regular", reveal = false, caption }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const tableId = useId();
  const showLabels = segments.length <= LABEL_LIMIT;
  const agreeing = segments.filter((s) => s.genre === winner).length;
  const height = size === "hero" ? "h-48 sm:h-56" : "h-36 sm:h-44";
  // Playlist tracks are judged on an excerpt from the middle, so the strip may not start at 0:00.
  const start = segments[0]?.startSec ?? 0;
  const end = start > 0 ? segments[segments.length - 1]!.endSec : durationSec;
  const active = hover === null ? null : segments[hover];

  const summary =
    caption ??
    (winner ? `${agreeing} of ${segments.length} slices were classified as ${genreLabel(winner)}.` : `${segments.length} slices.`);

  return (
    <figure className="w-full">
      <div className="relative">
        <div
          className={`flex ${height} items-end gap-[2px]`}
          role="img"
          aria-label={summary}
          onMouseLeave={() => setHover(null)}
        >
          {segments.map((s, i) => {
            const isWinner = s.genre === winner;
            return (
              <div
                key={s.index}
                onMouseEnter={() => setHover(i)}
                className={`relative flex h-full min-w-[3px] flex-1 origin-bottom items-end justify-center overflow-hidden rounded-t-[4px] pb-2 transition-[filter] ${
                  isWinner ? "bg-label text-white" : "bg-quiet text-ink"
                } ${hover === i ? "brightness-90" : ""}`}
                style={reveal ? { animation: `spine-in 420ms cubic-bezier(.2,.7,.2,1) ${i * 45}ms both` } : undefined}
              >
                {showLabels && (
                  <span
                    aria-hidden
                    className={`type-spine whitespace-nowrap [writing-mode:vertical-rl] rotate-180 ${size === "hero" ? "text-base sm:text-lg" : "text-sm"}`}
                  >
                    {genreLabel(s.genre)}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {active && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[var(--radius-control)] bg-ink px-3 py-2 text-sm text-white shadow-lg"
            style={{ left: `${((hover! + 0.5) / segments.length) * 100}%` }}
          >
            <span className="tabular">
              {formatDuration(active.startSec)}–{formatDuration(active.endSec)}
            </span>
            <span className="ml-3 font-semibold">{genreLabel(active.genre)}</span>
            <span className="ml-2 tabular text-white/75">score {formatPercent(active.confidence)}</span>
          </div>
        )}
      </div>

      <div className="mt-2 flex justify-between text-xs text-graphite tabular" aria-hidden>
        <span>{formatDuration(start)}</span>
        <span>{formatDuration(end)}</span>
      </div>

      <figcaption className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm text-graphite">
        <span>{summary}</span>
        <details className="group">
          <summary className="cursor-pointer select-none text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
            Show slices as a table
          </summary>
          <div className="mt-3 max-h-72 overflow-auto rounded-[var(--radius-panel)] border border-rule bg-panel">
            <table className="w-full text-left text-sm tabular" id={tableId}>
              <thead className="sticky top-0 bg-panel text-graphite">
                <tr>
                  <th className="px-3 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Genre</th>
                  <th className="px-3 py-2 text-right font-medium">Score</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((s) => (
                  <tr key={s.index} className="border-t border-rule">
                    <td className="px-3 py-1.5">
                      {formatDuration(s.startSec)}–{formatDuration(s.endSec)}
                    </td>
                    <td className="px-3 py-1.5">{genreLabel(s.genre)}</td>
                    <td className="px-3 py-1.5 text-right">{formatPercent(s.confidence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </figcaption>
    </figure>
  );
}

/** Shown while a track is being analysed: the spines rise and fall as if listening. */
export function ListeningStrip({ count = 10 }: { count?: number }) {
  return (
    <div className="flex h-36 items-end gap-[2px] sm:h-44" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="h-full flex-1 origin-bottom rounded-t-[4px] bg-quiet"
          style={{ animation: `spine-listen 1.1s ease-in-out ${i * 90}ms infinite` }}
        />
      ))}
    </div>
  );
}
