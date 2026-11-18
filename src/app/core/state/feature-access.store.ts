import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';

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

interface FeatureAccessResponse {
  tenant_id: number;
  features: { key: string; available: boolean; reason: string }[];
}

interface FeatureAccessSnapshot {
  scope: string;
  state: 'ready' | 'error';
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

      const request = this.api.get<FeatureAccessResponse>('feature-access').subscribe({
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
              : { scope, state: 'error', features: [] },
          );
        },
        error: () => {
          if (scope === this.scope() && revision === this.revision()) {
            this.snapshot.set({ scope, state: 'error', features: [] });
          }
        },
      });
      cleanup(() => request.unsubscribe());
    });

    if (this.document.defaultView) {
      fromEvent(this.document.defaultView, 'focus')
        .pipe(takeUntilDestroyed())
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
    if (!state) {
      return 'featureAccess.checking';
    }
    if (state === 'error') {
      return 'featureAccess.checkFailed';
    }

    return UNAVAILABLE_MESSAGE[key];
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
      this.refresh();
    }
    return true;
  }

  refresh(): void {
    if (this.scope()) {
      this.snapshot.set(null);
      this.revision.update((revision) => revision + 1);
    }
  }
}
