import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, fromEvent, merge, timer, timeout } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { SessionStore } from '@core/auth/session.store';
import { TenantService } from '@core/tenant/tenant.service';

export const WISHLIST_ADD = 'customer.wishlist.add';
export const STOCK_WATCH_SUBSCRIBE = 'customer.stock-watch.subscribe';
export const REVIEW_CREATE = 'customer.reviews.create';
export const REVIEW_VOTE = 'customer.reviews.vote';
export const QUESTION_ASK = 'customer.questions.ask';

const UNAVAILABLE_MESSAGE = {
  [WISHLIST_ADD]: 'featureAccess.wishlistUnavailable',
  [STOCK_WATCH_SUBSCRIBE]: 'featureAccess.stockUnavailable',
  [REVIEW_CREATE]: 'featureAccess.reviewUnavailable',
  [REVIEW_VOTE]: 'featureAccess.voteUnavailable',
  [QUESTION_ASK]: 'featureAccess.questionUnavailable',
} as const;

type CustomerFeature = keyof typeof UNAVAILABLE_MESSAGE;

export function isShopperFeatureDenial(error: HttpErrorResponse): boolean {
  const feature = error.error?.data?.feature;
  return error.status === 403 && typeof feature === 'string' && Object.hasOwn(UNAVAILABLE_MESSAGE, feature);
}

interface FeatureAccessResponse {
  tenant_id: number;
  features: { key: string; available: boolean; reason: string }[];
}

interface FeatureAccessSnapshot {
  scope: string;
  state: 'loading' | 'ready' | 'error';
  features: FeatureAccessResponse['features'];
}

/** Only signed-in shopper mutations consume these store-local decisions. */
@Injectable({ providedIn: 'root' })
export class FeatureAccessStore {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);
  private readonly document = inject(DOCUMENT);
  private readonly snapshot = signal<FeatureAccessSnapshot | null>(null);
  private readonly revision = signal(0);

  /** A token refresh preserves the session id. Signing in again creates a new one. */
  readonly scope = computed(() => {
    const credential = this.session.credential();
    return credential && this.session.isAuthenticated()
      ? JSON.stringify([this.tenant.tenantId(), credential.sessionId ?? credential.token])
      : null;
  });

  private readonly current = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.scope === this.scope() ? snapshot : null;
  });

  constructor() {
    effect((cleanup) => {
      const scope = this.scope();
      const revision = this.revision();
      const tenantId = this.tenant.tenantId();
      if (!scope) {
        return;
      }
      if (this.document.defaultView?.navigator.onLine === false) {
        this.snapshot.set({ scope, state: 'error', features: untracked(() => this.knownDenials()) });
        return;
      }

      const request = this.api.get<FeatureAccessResponse>('feature-access')
        .pipe(timeout({ first: 10_000 })).subscribe({
        next: (data) => {
          if (scope !== this.scope() || revision !== this.revision()) {
            return;
          }
          const valid =
            data &&
            Number.isSafeInteger(data.tenant_id) &&
            data.tenant_id > 0 &&
            (!tenantId || Number(tenantId) === data.tenant_id) &&
            Array.isArray(data.features);
          this.snapshot.set(
            valid
              ? { scope, state: 'ready', features: data.features }
              : { scope, state: 'error', features: this.knownDenials() },
          );
        },
        error: () => {
          if (scope === this.scope() && revision === this.revision()) {
            this.snapshot.set({ scope, state: 'error', features: this.knownDenials() });
          }
        },
      });
      cleanup(() => request.unsubscribe());
    });

    if (this.document.defaultView) {
      merge(
        fromEvent(this.document.defaultView, 'focus'),
        fromEvent(this.document.defaultView, 'online'),
        fromEvent(this.document.defaultView, 'offline'),
        fromEvent(this.document, 'visibilitychange'),
        timer(60_000, 60_000),
      ).pipe(filter(() => this.document.visibilityState === 'visible'), takeUntilDestroyed())
        .subscribe(() => this.refresh());
    }
  }

  isAvailable(key: CustomerFeature): boolean {
    return this.current()?.features.find((decision) => decision.key === key)?.available === true;
  }

  messageKey(key: CustomerFeature): string | null {
    if (!this.scope() || this.isAvailable(key)) {
      return null;
    }

    const state = this.current()?.state;
    const decision = this.current()?.features.find((entry) => entry.key === key);
    if (!state || (state === 'loading' && !decision)) {
      return 'featureAccess.checking';
    }
    if (state === 'error' && !decision) {
      return 'featureAccess.checkFailed';
    }

    return decision?.reason === 'service_restricted'
      ? 'featureAccess.temporarilyUnavailable'
      : UNAVAILABLE_MESSAGE[key];
  }

  private knownDenials(): FeatureAccessResponse['features'] {
    return this.current()?.features.filter((entry) => entry.available === false) ?? [];
  }

  /** Invalidate a stale grant after a policy-specific write denial. */
  refreshAfterDenial(error: unknown, key: CustomerFeature, scope: string): boolean {
    if (
      !(error instanceof HttpErrorResponse) ||
      error.status !== 403 ||
      error.error?.data?.feature !== key
    ) {
      return false;
    }
    if (this.scope() === scope) {
      const features = this.current()?.features ?? [];
      const reason = error.error?.data?.reason;
      this.snapshot.set({
        scope,
        state: 'ready',
        features: [
          ...features.filter((decision) => decision.key !== key),
          { key, available: false, reason: typeof reason === 'string' ? reason : 'unavailable' },
        ],
      });
      this.revision.update((revision) => revision + 1);
    }
    return true;
  }

  refresh(): void {
    const scope = this.scope();
    if (scope) {
      this.snapshot.set({ scope, state: 'loading', features: this.knownDenials() });
      this.revision.update((revision) => revision + 1);
    }
  }
}
