import { db } from "@career-portal/database";

/** Deadlines are calendar dates in Vietnam time. */
const DEADLINE_TIME_ZONE = "Asia/Ho_Chi_Minh";

/** How often the API checks for overdue postings while it runs. */
const EXPIRE_INTERVAL_MS = 10 * 60 * 1000;

/** Reads (job lists, job detail) run the check again at most this often. */
const READ_THROTTLE_MS = 60 * 1000;

/** Marks rows changed by this check, like system_seed / system_delete. */
const EXPIRE_ACTOR = "system_expire";

/** Today's date (YYYY-MM-DD) in Vietnam time. */
function todayInVietnam(now: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DEADLINE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Moves "Đang tuyển" (OPEN) postings whose deadline is before today to "Hết hạn" (EXPIRED).
 * Drafts, paused and closed postings are left alone. A deadline is a date stored as midnight
 * UTC (see parseDeadline), so a posting stays open through its deadline day.
 * Returns how many postings were expired.
 */
export async function expireOverdueJobs(now = new Date()): Promise<number> {
  const startOfToday = new Date(`${todayInVietnam(now)}T00:00:00.000Z`);
  const result = await db.job.updateMany({
    where: { isdelete: false, status: "OPEN", deadline: { lt: startOfToday } },
    data: { status: "EXPIRED", userupdated_at: EXPIRE_ACTOR },
  });
  if (result.count > 0) {
    console.log(`[job-expiry] ${result.count} job(s) past their deadline moved to EXPIRED`);
  }
  return result.count;
}

let lastRun = 0;
let running: Promise<unknown> | null = null;

/**
 * Runs expireOverdueJobs before job reads so lists never show an overdue posting as open,
 * at most once per READ_THROTTLE_MS. Never throws: a failed check must not break the read.
 */
export async function expireOverdueJobsBeforeRead(): Promise<void> {
  const now = Date.now();
  if (now - lastRun < READ_THROTTLE_MS) {
    if (running) await running;
    return;
  }
  lastRun = now;
  running = expireOverdueJobs().catch((error) => {
    console.error("[job-expiry] check failed:", error);
  });
  try {
    await running;
  } finally {
    running = null;
  }
}

/** Runs the check now and then every EXPIRE_INTERVAL_MS while the API is up. */
export function startJobExpiryTimer(): void {
  void expireOverdueJobsBeforeRead();
  const timer = setInterval(() => {
    lastRun = 0;
    void expireOverdueJobsBeforeRead();
  }, EXPIRE_INTERVAL_MS);
  // Do not keep the process alive just for this timer.
  timer.unref?.();
}
