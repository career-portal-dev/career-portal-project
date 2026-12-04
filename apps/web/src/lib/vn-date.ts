/** Job deadlines are calendar dates in Vietnam time (the API expires postings the same way). */
const DEADLINE_TIME_ZONE = "Asia/Ho_Chi_Minh";

/**
 * Today's date (YYYY-MM-DD) in Vietnam time. A posting stays open through its deadline day,
 * so it is live while `deadline >= todayInVietnam()`.
 */
export function todayInVietnam(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DEADLINE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
