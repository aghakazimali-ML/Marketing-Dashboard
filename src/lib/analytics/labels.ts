export const STAT_KINDS = ["SESSIONS_BY_CHANNEL", "ENGAGED_SESSIONS_BY_CHANNEL", "KEY_EVENTS_BY_CHANNEL", "SESSION_ENGAGEMENT_SEC_BY_CHANNEL", "NEW_USERS_BY_CHANNEL", "USERS_BY_COUNTRY", "VIEWS_BY_PAGE", "PAGE_USERS", "PAGE_KEY_EVENTS", "PAGE_ENGAGEMENT_SEC", "EVENT_COUNT", "EVENT_USERS", "KEY_EVENTS", "BOUNCE_RATE"] as const;
export type StatKind = (typeof STAT_KINDS)[number];

export const STAT_LABEL: Record<StatKind, string> = {
  SESSIONS_BY_CHANNEL: "Sessions by channel",
  ENGAGED_SESSIONS_BY_CHANNEL: "Engaged sessions by channel",
  KEY_EVENTS_BY_CHANNEL: "Key events by channel",
  SESSION_ENGAGEMENT_SEC_BY_CHANNEL: "Average session engagement by channel",
  NEW_USERS_BY_CHANNEL: "New users by channel",
  USERS_BY_COUNTRY: "Active users by country",
  VIEWS_BY_PAGE: "Views by page",
  PAGE_USERS: "Active users by page",
  PAGE_KEY_EVENTS: "Key events by page",
  PAGE_ENGAGEMENT_SEC: "Average engagement seconds by page",
  EVENT_COUNT: "Events",
  EVENT_USERS: "Users by event",
  KEY_EVENTS: "Key events",
  BOUNCE_RATE: "Bounce rate",
};

