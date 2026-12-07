/**
 * Job deadlines are calendar dates in Vietnam time (the API expires postings the same way):
 * UTC+7 all year, Vietnam has no daylight saving.
 */
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Today's date (YYYY-MM-DD) in Vietnam time. A posting stays open through its deadline day,
 * so it is live while `deadline >= todayInVietnam()`.
 */
export function todayInVietnam(now: Date = new Date()): string {
  // Not Intl locale formatting: its output depends on the browser / Node ICU data.
  return new Date(now.getTime() + VIETNAM_UTC_OFFSET_MS).toISOString().slice(0, 10);
}
