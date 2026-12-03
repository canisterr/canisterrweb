export type RatingCounts = {
  bad: number;
  average: number;
  good: number;
  masterpiece: number;
};

export type DivideClassification = "United" | "Mixed" | "Divisive" | "Polarizing";
export type RatingVerdict = "Bad" | "Average" | "Good" | "Masterpiece";

export type DivideScore = {
  score: number;
  classification: DivideClassification;
  verdict: RatingVerdict;
  ratingCount: number;
};

export const MIN_DIVIDE_RATINGS = 1;

export function calculateDivideScore(counts: RatingCounts): DivideScore | null {
  const votes = [counts.bad, counts.average, counts.good, counts.masterpiece];
  const ratingCount = votes.reduce((total, count) => total + count, 0);
  if (ratingCount < MIN_DIVIDE_RATINGS) return null;

  const mean = votes.reduce((total, count, value) => total + count * value, 0) / ratingCount;
  const verdicts: RatingVerdict[] = ["Bad", "Average", "Good", "Masterpiece"];
  // Map the mean to its nearest verdict, resolving exact midpoints toward Average/the lower verdict.
  const verdictIndex = Math.max(0, Math.min(verdicts.length - 1, Math.ceil(mean - 0.5)));
  const verdict = verdicts[verdictIndex];
  const variance = votes.reduce(
    (total, count, value) => total + count * (value - mean) ** 2,
    0
  ) / ratingCount;
  const rawScore = Math.min(100, (Math.sqrt(variance) / 1.5) * 100);
  const score = Math.round(rawScore * 10) / 10;

  const classification: DivideClassification = rawScore <= 25
    ? "United"
    : rawScore <= 50
      ? "Mixed"
      : rawScore <= 75
        ? "Divisive"
        : "Polarizing";

  return { score, classification, verdict, ratingCount };
}
