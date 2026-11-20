import { HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { finalize } from 'rxjs';

import { isApiRequest } from './api-request';

/**
 * Counts in-flight `user-api` requests so a caller can wait until the
 * requests started after a given moment have settled (e.g. the backend
 * refetch that follows a language switch). Each request gets a rising
 * sequence number; `mark()` returns the next number and `whenSettled(mark)`
 * resolves once no request with a number >= mark is still in flight.
 */
@Injectable({ providedIn: 'root' })
export class HttpActivityTracker {
  private sequence = 0;
  private readonly inFlight = new Set<number>();
  private waiters: { mark: number; resolve: () => void }[] = [];

  /** Sequence number the next request will receive. */
  mark(): number {
    return this.sequence;
  }

  /** Number of API requests currently in flight. */
  pending(): number {
    return this.inFlight.size;
  }

  start(): number {
    const id = this.sequence++;
    this.inFlight.add(id);
    return id;
  }

  end(id: number): void {
    if (!this.inFlight.delete(id)) {
      return;
    }
    this.flush();
  }

  /** Resolves once every request numbered >= `mark` has finished. */
  whenSettled(mark: number): Promise<void> {
    return new Promise((resolve) => {
      if (!this.busySince(mark)) {
        resolve();
        return;
      }
      this.waiters.push({ mark, resolve });
    });
  }

  private busySince(mark: number): boolean {
    for (const id of this.inFlight) {
      if (id >= mark) {
        return true;
      }
    }
    return false;
  }

  private flush(): void {
    const ready = this.waiters.filter(({ mark }) => !this.busySince(mark));
    if (!ready.length) {
      return;
    }
    this.waiters = this.waiters.filter((waiter) => !ready.includes(waiter));
    ready.forEach(({ resolve }) => resolve());
  }
}

/** Registers every API request with `HttpActivityTracker` for its lifetime. */
export const httpActivityInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApiRequest(request)) {
    return next(request);
  }
  const tracker = inject(HttpActivityTracker);
  const id = tracker.start();
  return next(request).pipe(finalize(() => tracker.end(id)));
};
