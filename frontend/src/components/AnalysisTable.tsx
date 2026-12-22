import { Link } from "react-router";
import type { AnalysisSummary } from "@/api";
import { genreLabel } from "@/lib/genres";
import { filedGenre } from "@/lib/tracks";
import { formatDateTime, formatDuration, formatPercent } from "@/lib/format";

function GenreCell({ a }: { a: AnalysisSummary }) {
  if (a.status === "failed") return <span className="text-danger">Failed</span>;
  if (a.status === "queued") return <span className="text-graphite">Waiting</span>;
  const genre = filedGenre(a);
  if (a.status === "processing" || !genre) return <span className="text-graphite">Processing</span>;
  return <span className="font-semibold">{genreLabel(genre)}</span>;
}

export function AnalysisTable({ rows, caption }: { rows: AnalysisSummary[]; caption: string }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-graphite">
          <tr className="border-b border-rule">
            <th scope="col" className="py-2.5 pr-4 pl-5 font-medium sm:pl-0">Track</th>
            <th scope="col" className="py-2.5 pr-4 font-medium">Genre</th>
            <th scope="col" className="py-2.5 pr-4 text-right font-medium">Confidence</th>
            <th scope="col" className="py-2.5 pr-4 text-right font-medium">Length</th>
            <th scope="col" className="py-2.5 pr-5 text-right font-medium sm:pr-0">Analyzed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} className="group border-b border-rule last:border-0 hover:bg-paper/60">
              <td className="max-w-[18rem] py-3 pr-4 pl-5 sm:pl-0">
                <Link
                  to={`/analyses/${a.id}`}
                  className="block truncate font-medium underline decoration-transparent underline-offset-4 group-hover:decoration-ink"
                  title={a.originalFilename}
                >
                  {a.originalFilename}
                </Link>
              </td>
              <td className="py-3 pr-4">
                <GenreCell a={a} />
              </td>
              <td className="py-3 pr-4 text-right tabular">{a.topConfidence == null ? "–" : formatPercent(a.topConfidence)}</td>
              <td className="py-3 pr-4 text-right tabular text-graphite">{formatDuration(a.durationSec)}</td>
              <td className="py-3 pr-5 text-right whitespace-nowrap text-graphite sm:pr-0">{formatDateTime(a.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
