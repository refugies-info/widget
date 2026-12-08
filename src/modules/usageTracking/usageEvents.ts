import type { VisitorFilters } from "../dispositif/dispositif.visitorFilters.js";
import { USAGE_EVENTS, type UsageEvent } from "./usageEvents.constants.js";

const MAX_KEYWORD_LENGTH = 50;
// A phone number, an email or an id typed in the search bar must never be stored
const LIKELY_PERSONAL_DATA = /[\d@]/;

export const normalizeSearchKeyword = (keyword: string) => {
  const normalized = keyword.trim().toLowerCase().replace(/\s+/g, " ").slice(0, MAX_KEYWORD_LENGTH);
  return normalized && !LIKELY_PERSONAL_DATA.test(normalized) ? normalized : null;
};

/** Page 1 is a new search (filters reset the page), the next pages are pagination. */
export const listRequestEvents = (
  page: number,
  { keyword, filters }: VisitorFilters,
): UsageEvent[] => {
  if (page > 1) return [{ event: USAGE_EVENTS.PAGE_CHANGE, value: String(page) }];

  const events: UsageEvent[] = Object.entries(filters).flatMap(([key, values]) =>
    (values ?? []).map((value) => ({
      event: USAGE_EVENTS.FILTER_APPLY,
      value: `${key}:${String(value)}`,
    })),
  );
  const search = keyword ? normalizeSearchKeyword(keyword) : null;
  if (search) events.push({ event: USAGE_EVENTS.SEARCH, value: search });
  return events;
};
