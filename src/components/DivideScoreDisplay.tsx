import { calculateDivideScore, type RatingCounts } from "@/lib/divide-score";

export default function DivideScoreDisplay({ counts }: { counts: RatingCounts }) {
  const result = calculateDivideScore(counts);
  const scoreColor = result?.classification === "Polarizing"
    ? "#fb7185"
    : result?.classification === "Divisive"
      ? "#ff7a1a"
      : result?.classification === "Mixed"
        ? "#ffb36b"
        : "#f5f0de";
  return (
    <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-3.5 py-3 text-left sm:px-4">
      <div className="min-w-0">
        <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/40">Verdict</p>
        <p className="mt-1 truncate text-sm font-bold text-[#f5f0de]">{result?.verdict ?? "Waiting for ratings"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <div aria-label={result ? `Divide score ${result.score} out of 100, ${result.classification}` : "Divide score unavailable"} className="min-w-0 text-right">
          <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-white/40">Divide score</p>
          <div className="mt-1 flex items-center justify-end gap-2 whitespace-nowrap">
            <p className="text-sm font-bold leading-none text-[#f5f0de]">
              {result ? result.score : "—"}<span className="ml-0.5 text-[10px] font-semibold text-white/35">/100</span>
            </p>
            <span aria-hidden="true" className="h-3 w-px bg-white/15" />
            <p className="text-[10px] font-semibold" style={{ color: result ? scoreColor : "rgba(255,255,255,.4)" }}>
              {result?.classification ?? "No score yet"}
            </p>
          </div>
        </div>
        <details className="group relative">
          <summary aria-label="About Divide Score" className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-full border border-white/15 text-[11px] font-bold text-white/45 transition hover:border-[#ff9b52]/60 hover:text-[#ffb36b] [&::-webkit-details-marker]:hidden">i</summary>
          <p className="absolute right-0 top-8 z-20 w-52 rounded-lg border border-white/10 bg-[#171717] p-3 text-left text-xs leading-5 text-white/75 shadow-xl">
            Divide Score shows how much viewers disagree. A higher score means a more divided crowd; it is not a quality rating.
          </p>
        </details>
      </div>
    </div>
  );
}
