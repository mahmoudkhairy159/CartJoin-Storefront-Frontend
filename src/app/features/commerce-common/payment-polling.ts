/**
 * Shared gateway-status polling schedule: 2s, 3s, 5s, then every 10s —
 * stopped after 2 minutes or as soon as the caller reports a terminal state.
 * Used by the payment-return page and the invoice payment-action box so both
 * surfaces behave identically.
 */
export const PAYMENT_POLL_SCHEDULE_MS = [2000, 3000, 5000] as const;
export const PAYMENT_POLL_INTERVAL_MS = 10_000;
export const PAYMENT_POLL_WINDOW_MS = 120_000;

/** Delay before the `pollIndex`-th automatic refresh. */
export function paymentPollDelayMs(pollIndex: number): number {
  return pollIndex < PAYMENT_POLL_SCHEDULE_MS.length
    ? PAYMENT_POLL_SCHEDULE_MS[pollIndex]!
    : PAYMENT_POLL_INTERVAL_MS;
}

export interface PaymentPollingOptions {
  /** Called after each scheduled delay (never for the initial fetch). */
  tick: () => void;
  /** True once a terminal state / success makes further polling pointless. */
  isDone: () => boolean;
  /** Called once polling ends on its own (terminal state or window elapsed). */
  onEnd?: () => void;
  /** Resume an existing schedule (e.g. after a refresh re-rendered the box). */
  startIndex?: number;
  /** Origin of the 2-minute window; defaults to now. */
  windowStart?: number;
}

/**
 * Schedules `tick` after each backoff delay until `isDone()` turns true, the
 * 2-minute window elapses, or the returned stop function is called. The stop
 * function is idempotent and never fires `onEnd` — it is meant for teardown.
 */
export function runPaymentPolling(options: PaymentPollingOptions): () => void {
  const windowStart = options.windowStart ?? Date.now();
  let pollIndex = options.startIndex ?? 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const finish = () => {
    stop();
    options.onEnd?.();
  };

  const schedule = () => {
    if (stopped || options.isDone() || Date.now() - windowStart >= PAYMENT_POLL_WINDOW_MS) {
      finish();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (stopped || options.isDone() || Date.now() - windowStart >= PAYMENT_POLL_WINDOW_MS) {
        finish();
        return;
      }
      options.tick();
      pollIndex += 1;
      schedule();
    }, paymentPollDelayMs(pollIndex));
  };
  schedule();

  return stop;
}
