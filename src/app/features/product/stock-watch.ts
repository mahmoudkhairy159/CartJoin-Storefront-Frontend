import { DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { CatalogApi } from '@core/api/catalog.api';
import { FeatureAccessStore, STOCK_WATCH_SUBSCRIBE } from '@core/state/feature-access.store';

interface WatchState {
  scope: string;
  variantId: number;
  watching: boolean | null;
  busy: boolean;
}

/** Page-local state. A null watch value means that only a status check is safe. */
export function createStockWatch(selectedId: () => number | undefined) {
  const catalog = inject(CatalogApi);
  const access = inject(FeatureAccessStore);
  const destroy = inject(DestroyRef);
  const variantId = computed(selectedId);
  const revision = signal(0);
  const state = signal<WatchState | null>(null);
  const pending = new Map<number, WatchState>();
  const current = computed(() => {
    const value = state();
    return value?.scope === access.scope() && value.variantId === variantId() ? value : null;
  });
  const watching = computed(() => current()?.watching === true);
  const busy = computed(() => current()?.busy ?? true);
  const failed = computed(() => current()?.watching === null);
  const disabled = computed(() =>
    busy() || (!failed() && !watching() && !access.isAvailable(STOCK_WATCH_SUBSCRIBE)),
  );

  effect((cleanup) => {
    const id = variantId();
    const scope = access.scope();
    revision();
    state.set(null);
    if (!id || !scope) return;

    // Returning to a variant mid-write must not issue a racing read or a second write.
    const saving = pending.get(id);
    if (saving?.scope === scope) {
      state.set(saving);
      return;
    }
    const receive = (value?: boolean) => state.set({
      scope, variantId: id, busy: false, watching: typeof value === 'boolean' ? value : null,
    });
    const read = untracked(() => catalog.stockWatch(id).subscribe({
      next: (data) => receive(data?.watching),
      error: () => receive(),
    }));
    cleanup(() => read.unsubscribe());
  });

  function activate(): void {
    const value = current();
    if (!value || disabled()) return;
    const { scope, variantId: id, watching } = value;
    if (watching === null) {
      state.set(null);
      revision.update((n) => n + 1);
      return;
    }

    const saving = { ...value, busy: true };
    pending.set(id, saving);
    state.set(saving);
    const finish = (result?: boolean) => {
      if (pending.get(id) === saving) pending.delete(id);
      if (current() === saving) {
        state.set({ ...value, watching: typeof result === 'boolean' ? result : null });
      }
    };
    catalog.stockWatch(id, !watching).pipe(takeUntilDestroyed(destroy)).subscribe({
      next: (data) => finish(data?.watching),
      error: (error: unknown) => {
        const denied = !watching && access.refreshAfterDenial(error, STOCK_WATCH_SUBSCRIBE, scope);
        finish(denied ? false : undefined);
      },
    });
  }

  return { watching, busy, failed, disabled, activate };
}
