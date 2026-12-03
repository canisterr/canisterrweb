export function normalizeMovieSearchText(value: string): string {
  return value
    .replace(/&/g, " and ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function toTmdbMovieSearchQuery(value: string): string {
  return value.replace(/\band\b/gi, "&").replace(/\s+/g, " ").trim();
}

function editDistance(left: string, right: string): number {
  const matrix = Array.from({ length: left.length + 1 }, (_, row) =>
    Array.from({ length: right.length + 1 }, (_, column) => row === 0 ? column : column === 0 ? row : 0)
  );

  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const substitution = matrix[row - 1][column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1);
      matrix[row][column] = Math.min(matrix[row - 1][column] + 1, matrix[row][column - 1] + 1, substitution);
      if (row > 1 && column > 1 && left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1]) {
        matrix[row][column] = Math.min(matrix[row][column], matrix[row - 2][column - 2] + 1);
      }
    }
  }

  return matrix[left.length][right.length];
}

export function movieSearchMatchScore(title: string, query: string): number {
  const normalizedTitle = normalizeMovieSearchText(title);
  const normalizedQuery = normalizeMovieSearchText(query);
  if (!normalizedTitle || !normalizedQuery) return 0;
  if (normalizedTitle === normalizedQuery) return 100;
  if (normalizedTitle.includes(normalizedQuery)) return 70;

  const titleWords = normalizedTitle.split(" ");
  return normalizedQuery.split(" ").reduce((score, queryWord) => {
    const bestDistance = Math.min(...titleWords.map((word) => editDistance(queryWord, word)));
    const allowedDistance = queryWord.length >= 7 ? 2 : 1;
    if (bestDistance === 0) return score + 20;
    if (bestDistance <= allowedDistance) return score + 10;
    return score;
  }, 0);
}
