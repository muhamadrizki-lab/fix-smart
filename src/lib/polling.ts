/**
 * Visibility- & idle-aware polling helper that avoids firing background API
 * requests while the browser tab is hidden/minimized or inactive for long
 * periods, and refreshes once upon return if the interval has elapsed.
 */
export function createVisibilityAwareInterval(
  callback: () => void,
  intervalMs: number,
  idleTimeoutMs = 10 * 60 * 1000
): () => void {
  let lastRunAt = Date.now();
  let lastActivityAt = Date.now();
  let pausedForIdle = false;

  const isVisibleAndActive = () => {
    if (typeof document !== "undefined" && document.hidden) return false;
    if (Date.now() - lastActivityAt > idleTimeoutMs) {
      pausedForIdle = true;
      return false;
    }
    return true;
  };

  const runIfVisible = () => {
    if (!isVisibleAndActive()) {
      return;
    }
    lastRunAt = Date.now();
    callback();
  };

  const timer = setInterval(runIfVisible, intervalMs);

  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && !document.hidden) {
      lastActivityAt = Date.now();
      pausedForIdle = false;
      if (Date.now() - lastRunAt >= intervalMs) {
        lastRunAt = Date.now();
        callback();
      }
    }
  };

  const handleActivity = () => {
    const now = Date.now();
    const wasIdle = pausedForIdle || now - lastActivityAt > idleTimeoutMs;
    lastActivityAt = now;
    if (wasIdle) {
      pausedForIdle = false;
      if (typeof document === "undefined" || !document.hidden) {
        if (now - lastRunAt >= intervalMs) {
          lastRunAt = now;
          callback();
        }
      }
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", handleActivity, { passive: true });
    window.addEventListener("keydown", handleActivity, { passive: true });
    window.addEventListener("focus", handleActivity, { passive: true });
  }

  return () => {
    clearInterval(timer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
      window.removeEventListener("focus", handleActivity);
    }
  };
}

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface QuarterHourSchedule {
  slotLabel: string;
  label: string;
  countdownSeconds: number;
  countdownText: string;
}

/**
 * Returns a deterministic slot identifier for 15-minute multiples (:00, :15, :30, :45) in WIB.
 */
export function getQuarterHourSlotId(date = new Date()): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const yyyy = wib.getUTCFullYear();
  const mm = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(wib.getUTCDate()).padStart(2, "0");
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const q = String(Math.floor(wib.getUTCMinutes() / 15) * 15).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}-${hh}-${q}`;
}

/**
 * Computes the next 15-minute multiple (:00, :15, :30, :45 WIB) and live countdown.
 */
export function getNextQuarterHourSchedule(now = new Date()): QuarterHourSchedule {
  const nextBoundaryMs = (Math.floor(now.getTime() / QUARTER_HOUR_MS) + 1) * QUARTER_HOUR_MS;
  const nextWib = new Date(nextBoundaryMs + WIB_OFFSET_MS);
  const hh = String(nextWib.getUTCHours()).padStart(2, "0");
  const mm = String(nextWib.getUTCMinutes()).padStart(2, "0");
  const slotLabel = `${hh}:${mm}`;

  const diffSeconds = Math.max(0, Math.ceil((nextBoundaryMs - now.getTime()) / 1000));
  const mins = Math.floor(diffSeconds / 60);
  const secs = diffSeconds % 60;

  return {
    slotLabel,
    label: `${slotLabel} WIB`,
    countdownSeconds: diffSeconds,
    countdownText: `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}d`,
  };
}

/**
 * Executes callback strictly on 15-minute clock multiples (:00, :15, :30, :45 WIB)
 * while the tab is visible and not idle. Catches up once on visibility/activity if
 * a 15-minute slot boundary crossed while hidden.
 */
export function createQuarterHourSync(
  callback: () => void,
  idleTimeoutMs = 30 * 60 * 1000
): () => void {
  let lastSyncedSlot = getQuarterHourSlotId();
  let lastActivityAt = Date.now();
  let pausedForIdle = false;

  const isVisibleAndActive = () => {
    if (typeof document !== "undefined" && document.hidden) return false;
    if (Date.now() - lastActivityAt > idleTimeoutMs) {
      pausedForIdle = true;
      return false;
    }
    return true;
  };

  const checkSlot = () => {
    if (!isVisibleAndActive()) return;
    const currentSlot = getQuarterHourSlotId();
    if (currentSlot !== lastSyncedSlot) {
      lastSyncedSlot = currentSlot;
      callback();
    }
  };

  const timer = setInterval(checkSlot, 10_000);

  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && !document.hidden) {
      lastActivityAt = Date.now();
      pausedForIdle = false;
      checkSlot();
    }
  };

  const handleActivity = () => {
    const now = Date.now();
    const wasIdle = pausedForIdle || now - lastActivityAt > idleTimeoutMs;
    lastActivityAt = now;
    if (wasIdle) {
      pausedForIdle = false;
      checkSlot();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", handleActivity, { passive: true });
    window.addEventListener("keydown", handleActivity, { passive: true });
    window.addEventListener("focus", handleActivity, { passive: true });
  }

  return () => {
    clearInterval(timer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
      window.removeEventListener("focus", handleActivity);
    }
  };
}

