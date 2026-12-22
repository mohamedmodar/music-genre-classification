interface Row {
  key: string;
  label: string;
  value: number;
  /** Text shown at the end of the row, e.g. "64%" or "3". */
  display: string;
}

interface Props {
  rows: Row[];
  /** Scale maximum. Defaults to the largest value. */
  max?: number;
  /** The one row printed in the label colour; the rest stay neutral. */
  highlightKey?: string | null;
  caption: string;
}

/**
 * Horizontal ranked bars. One highlight, everything else neutral, every row
 * labelled — ten genres can't each get a colour that stays distinguishable.
 */
export function BarList({ rows, max, highlightKey, caption }: Props) {
  const scaleMax = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {rows.map((r) => {
          const hi = r.key === highlightKey;
          const pct = Math.max(0, Math.min(1, r.value / scaleMax)) * 100;
          return (
            <tr key={r.key}>
              <th scope="row" className={`w-24 py-1.5 pr-3 text-left font-normal sm:w-28 ${hi ? "font-semibold text-ink" : "text-graphite"}`}>
                {r.label}
              </th>
              <td className="py-1.5" aria-hidden>
                <div className="h-2.5 w-full">
                  {pct > 0 && (
                    <div
                      className={`h-full rounded-r-[4px] ${hi ? "bg-label" : "bg-muted"}`}
                      style={{ width: `max(${pct}%, 3px)` }}
                    />
                  )}
                </div>
              </td>
              <td className={`w-14 py-1.5 pl-3 text-right tabular ${hi ? "font-semibold text-ink" : "text-graphite"}`}>{r.display}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
