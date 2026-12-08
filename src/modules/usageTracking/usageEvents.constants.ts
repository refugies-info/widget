export interface UsageEventDefinition {
  /** Stored in `widget_events.type` and read by the dashboard: never rename it, add an event instead. */
  readonly name: string;
  /** `false` stops counting this event, without touching the routes. */
  readonly enabled: boolean;
}

export const USAGE_EVENTS = {
  VIEW: { name: "view", enabled: true },
  CONTENT_CLICK: { name: "contentClick", enabled: true },
  FILTER_APPLY: { name: "filterApply", enabled: true },
  SEARCH: { name: "search", enabled: true },
  PAGE_CHANGE: { name: "pageChange", enabled: true },
  THUMBNAIL_LANGUAGE: { name: "thumbnailLanguage", enabled: true },
} satisfies Record<string, UsageEventDefinition>;

export interface UsageEvent {
  event: UsageEventDefinition;
  value: string;
}
