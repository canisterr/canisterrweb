import type { DailyCutEdition } from "@/lib/daily-cut-core";

export function createDailyCutMockEdition(editionDate: string): DailyCutEdition {
  return {
    id: `mock-${editionDate}`,
    edition_date: editionDate,
    edition_number: 1,
    headline: "A day in cinema, in six parts",
    introduction: "Sample layout only. These entries are mock content, not real cinema facts.",
    status: "partial",
    model: null,
    generated_at: null,
    published_at: null,
    updated_at: new Date().toISOString(),
    content: {
      mock: true,
      heroRecordId: "mock-story",
      onThisDay: [{ recordId: "mock-story", title: "Mock cinema milestone", description: "Sample editorial copy for the On This Day section.", sourceUrls: [], evidence: {} }],
      insideTheMovie: [],
      bornToday: [{ recordId: "mock-person", title: "Sample filmmaker", description: "Mock person card · Director · sample contribution.", profession: "Director", notableContribution: "Sample contribution", sourceUrls: [], evidence: {} }],
      releaseAnniversaries: [{ recordId: "mock-release", title: "Sample film", description: "Mock release anniversary · 2000 · 26 years.", year: 2000, anniversaryYears: 26, language: "Hindi", sourceUrls: [], evidence: {} }],
      didYouKnow: [],
      hiddenGem: { recordId: "mock-gem", title: "Sample hidden gem", description: "Sample recommendation reason, shown only to preview the layout.", sourceUrls: [], evidence: {} },
    },
  };
}
