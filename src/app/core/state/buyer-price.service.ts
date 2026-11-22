import { isPlatformBrowser } from '@angular/common';
import {
  Injectable,
  DestroyRef,
  DOCUMENT,
  PLATFORM_ID,
  Signal,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Observable, Subscriber, catchError, of } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartStore } from '@core/state/cart.store';
import { TenantService } from '@core/tenant/tenant.service';
import { BuyerDisplayQuote } from '@domain/models/catalog.model';

const MAX_BATCH_SIZE = 50;
const QUOTE_REFRESH_INTERVAL_MS = 60_000;

interface QuoteWatchOptions {
  quantity?: Signal<number>;
  refresh?: Signal<number>;
  batch?: boolean;
}

interface QueuedQuote {
  variantId: number;
  requestScope: object;
  subscriber: Subscriber<BuyerDisplayQuote | undefined>;
  cancelBatch?: () => void;
}

/** Browser-only quotes scoped to the current session, tenant, and currencies. */
@Injectable({ providedIn: 'root' })
export class BuyerPriceService {
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly preferences = inject(PreferencesStore);
  private readonly tenant = inject(TenantService);
  private readonly cart = inject(CartStore);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly refresh = signal(0);
  private readonly displayCurrency = computed(() => this.preferences.currencyId());
  private readonly payableCurrency = computed(
    () => this.cart.cart()?.currency_id ?? this.cart.cart()?.currency,
  );
  private readonly scope = computed(() => ({
    credential: this.session.credential(),
    tenantId: this.tenant.tenantId(),
    displayCurrency: this.displayCurrency(),
    payableCurrency: this.payableCurrency(),
  }));
  private queued: QueuedQuote[] = [];

  constructor() {
    const document = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const view = document.defaultView;
    if (!this.browser || !view) return;

    let refreshedAt = Date.now();
    const refreshVisibleQuotes = (): void => {
      const now = Date.now();
      if (document.visibilityState === 'hidden' || now - refreshedAt < QUOTE_REFRESH_INTERVAL_MS) {
        return;
      }
      refreshedAt = now;
      this.refresh.update((value) => value + 1);
    };
    const interval = view.setInterval(refreshVisibleQuotes, QUOTE_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshVisibleQuotes);
    view.addEventListener('focus', refreshVisibleQuotes);
    destroyRef.onDestroy(() => {
      view.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisibleQuotes);
      view.removeEventListener('focus', refreshVisibleQuotes);
    });
  }

  /** Call from the component's injection context so its quote stops when it is destroyed. */
  watch(
    variant: Signal<number | undefined | null>,
    options: QuoteWatchOptions = {},
  ): Signal<BuyerDisplayQuote | null> {
    const expiration = signal(0);
    const request = computed(() => {
      options.refresh?.();
      expiration();
      const variantId = variant();
      if (!this.browser || !variantId) return null;
      this.refresh();
      return { variantId, quantity: options.quantity?.() ?? 1, scope: this.scope() };
    });
    const result = signal<{
      request: NonNullable<ReturnType<typeof request>>;
      quote: BuyerDisplayQuote;
    } | null>(null);

    effect((onCleanup) => {
      const current = request();
      result.set(null);
      if (!current) return;

      let expiryTimer: ReturnType<typeof setTimeout> | undefined;
      const startedAt = performance.now();
      const subscription = untracked(() => {
        const { variantId, quantity, scope } = current;
        const source = options.batch
          ? this.batchQuote(variantId, scope)
          : this.catalog.displayQuote(variantId, quantity, scope.displayCurrency);
        return source.pipe(catchError(() => of(undefined))).subscribe((quote) => {
          if (
            request() !== current ||
            quote?.variant_id !== variantId ||
            quote.quantity !== quantity
          )
            return;
          if (quote.flash_applied && quote.flash_ends_at) {
            const duration = Date.parse(quote.flash_ends_at) - Date.parse(quote.evaluated_at);
            if (Number.isFinite(duration)) {
              const remaining = duration - (performance.now() - startedAt);
              expiryTimer = setTimeout(
                () => expiration.update((value) => value + 1),
                Math.min(Math.max(remaining, 500), QUOTE_REFRESH_INTERVAL_MS),
              );
              if (remaining <= 0) return;
            }
          }
          result.set({ request: current, quote });
        });
      });
      onCleanup(() => {
        subscription.unsubscribe();
        clearTimeout(expiryTimer);
      });
    });

    // Mask the old price immediately. The effect's cleanup can run after the view is checked.
    return computed(() => {
      const state = result();
      return state?.request === request() ? state.quote : null;
    });
  }

  private batchQuote(
    variantId: number,
    requestScope: object,
  ): Observable<BuyerDisplayQuote | undefined> {
    return new Observable((subscriber) => {
      const entry: QueuedQuote = { variantId, requestScope, subscriber };
      this.queued.push(entry);
      if (this.queued.length === 1) queueMicrotask(() => this.flushBatch());
      return () => entry.cancelBatch?.();
    });
  }

  private flushBatch(): void {
    const scope = this.scope();
    const pending = this.queued;
    this.queued = [];
    const byVariant = new Map<number, QueuedQuote[]>();
    for (const entry of pending) {
      if (entry.subscriber.closed) continue;
      if (entry.requestScope !== scope) {
        entry.subscriber.complete();
        continue;
      }
      const watchers = byVariant.get(entry.variantId) ?? [];
      watchers.push(entry);
      byVariant.set(entry.variantId, watchers);
    }
    const variantIds = [...byVariant.keys()];
    for (let start = 0; start < variantIds.length; start += MAX_BATCH_SIZE) {
      const ids = variantIds.slice(start, start + MAX_BATCH_SIZE);
      const members = ids.flatMap((id) => byVariant.get(id) ?? []);
      const request = this.catalog
        .displayQuotes(ids, scope.displayCurrency)
        .pipe(catchError(() => of([])))
        .subscribe((quotes) => {
          const byId = new Map(quotes.map((quote) => [quote.variant_id, quote]));
          for (const member of members) {
            if (scope === this.scope()) member.subscriber.next(byId.get(member.variantId));
            member.subscriber.complete();
          }
        });
      for (const member of members) {
        member.cancelBatch = () => {
          if (members.every((entry) => entry.subscriber.closed)) request.unsubscribe();
        };
      }
    }
  }
}
