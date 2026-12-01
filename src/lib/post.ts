/** Shared post helpers. Kept out of the components so the index, the tag
    pages and the post template cannot format a date three different ways. */

/** Post dates are calendar dates (a bare `2026-08-30` is UTC midnight), so
    they are always shown in UTC. Formatting in the local zone made the page
    depend on the build machine's zone, and the search page show a different
    day to every reader west or east of UTC. */
export const DATE_ZONE = "UTC";

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: DATE_ZONE,
  });
}

/** Rough reading time. 200 wpm is the usual desk figure; this is a hint for
    the reader, not a measurement, so it is deliberately unfussy. */
export function readingTime(body: string): number {
  const words = body.trim().split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}
