import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, interval } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { SessionStore } from '@core/auth/session.store';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { TenantService } from '@core/tenant/tenant.service';

interface PurchaseAvailability {
  new_purchases_available: boolean;
}

export const PURCHASE_PAUSED_MESSAGE = 'purchaseAvailability.paused';

export function isPurchaseAvailabilityDenial(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === 422 &&
    error.error?.errors?.code === 'new_purchases_unavailable'
  );
}

@Injectable({ providedIn: 'root' })
export class PurchaseAvailabilityStore {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);
  private readonly document = inject(DOCUMENT);
  private readonly revision = signal(0);
  private readonly snapshot = signal<{ scope: string; available: boolean | null } | null>(null);

  readonly scope = computed(() => {
    const credential = this.session.credential();
    return JSON.stringify([
      this.tenant.tenantId(),
      this.session.isAuthenticated() && credential
        ? (credential.sessionId ?? credential.token)
        : null,
    ]);
  });

  readonly paused = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.scope === this.scope() && snapshot.available === false;
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

    effect((cleanup) => {
      const scope = this.scope();
      const revision = this.revision();
      const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
      const apply = (available: boolean | null) => {
        if (scope === this.scope() && revision === this.revision()) {
          const previous = this.snapshot();
          if (available === null && previous?.scope === scope && previous.available === false) return;
          this.snapshot.set({ scope, available });
        }
      };
      const request = this.api
        .get<PurchaseAvailability>('storefront/purchase-availability', { context })
        .subscribe({
          next: (data) => {
            const available = data?.new_purchases_available;
            apply(typeof available === 'boolean' ? available : null);
          },
          error: () => apply(null),
        });
      cleanup(() => request.unsubscribe());
    });

    effect((cleanup) => {
      if (!this.paused()) return;

      const checks = interval(60_000).subscribe(() => {
        if (this.document.visibilityState === 'visible') this.refresh();
      });
      cleanup(() => checks.unsubscribe());
    });

    if (this.document.defaultView) {
      fromEvent(this.document.defaultView, 'focus')
        .pipe(takeUntilDestroyed())
        .subscribe(() => this.refresh());
    }
  }

  recordDenial(error: unknown, scope: string): boolean {
    if (scope !== this.scope() || !isPurchaseAvailabilityDenial(error)) return false;
    this.snapshot.set({ scope, available: false });
    this.refresh();
    return true;
  }

  refresh(): void {
    this.revision.update((value) => value + 1);
  }
}
