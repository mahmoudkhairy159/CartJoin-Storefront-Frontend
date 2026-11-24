import { Injectable, DestroyRef, Injector, effect, inject, signal, untracked } from '@angular/core';
import {
  Observable,
  Subscription,
  catchError,
  concatMap,
  from,
  finalize,
  map,
  of,
  timeout,
} from 'rxjs';
import { SessionStore } from '@core/auth/session.store';
import { BannerPlacement } from '@domain/models/storefront.model';
import { ShoppingMeasurementApi } from './shopping-measurement.api';
import { ShoppingMeasurementStorage } from './shopping-measurement.storage';
import { MeasurementPolicy, StoredMeasurement, policy } from './shopping-measurement.model';
@Injectable({ providedIn: 'root' })
export class ShoppingMeasurementStore {
  private readonly injector = inject(Injector);
  private get api() {
    return this.injector.get(ShoppingMeasurementApi);
  }
  private readonly storage = inject(ShoppingMeasurementStorage);
  private readonly session = inject(SessionStore);
  private readonly destroy = inject(DestroyRef);
  readonly policy = signal<MeasurementPolicy | null>(null);
  readonly choice = signal<'allowed' | 'off'>('off');
  readonly busy = signal(false);
  readonly unavailable = signal(false);
  readonly open = signal(false);
  readonly stopPending = signal(false);
  readonly stopStorageUnavailable = signal(false);
  readonly retryingStop = signal(false);
  private stopRequest?: Subscription;
  private stopExpiry?: ReturnType<typeof setTimeout>;
  private readonly retained = signal<StoredMeasurement | null>(null);
  private visible: number | null = null;
  private epoch = 0;
  private request?: Subscription;
  private viewRequest?: Subscription;
  private readonly seen = new Set<string>();
  private merging = false;
  private pendingClaim = false;
  private observedContext: string | null = null;
  private loaded = false;
  constructor() {
    effect(() => {
      const context = this.context();
      untracked(() => {
        if (this.observedContext !== null && this.observedContext !== context && !this.merging) {
          const old = this.retained();
          if (this.pendingClaim && old && context !== 'guest') {
            this.observedContext = context;
            this.confirmClaim();
            return;
          }
          ++this.epoch;
          this.request?.unsubscribe();
          this.viewRequest?.unsubscribe();
          this.busy.set(false);
          this.clearCapability();
          if (old) this.queueStop(old);
        }
        this.observedContext = context;
      });
    });
    const sync = (event: StorageEvent) => {
      const p = this.policy();
      if (p && event.key === this.storage.key(p) + '.choice') {
        this.choice.set(this.storage.choice(p));
        if (this.choice() === 'off') this.withdraw(false);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', sync);
      this.destroy.onDestroy(() => window.removeEventListener('storage', sync));
    }
    const online = () => this.retryStops();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', online);
      this.destroy.onDestroy(() => window.removeEventListener('online', online));
    }
    this.destroy.onDestroy(() => {
      this.stopRequest?.unsubscribe();
      if (this.stopExpiry) clearTimeout(this.stopExpiry);
      this.request?.unsubscribe();
      this.viewRequest?.unsubscribe();
    });
  }
  private context() {
    const credential = this.session.credential?.();
    return credential?.sessionId ? 'auth:' + credential.sessionId : 'guest';
  }
  private contextSettled() {
    const current = this.context();
    if (this.observedContext === null) this.observedContext = current;
    return this.observedContext === current;
  }
  private clearCapability() {
    const p = this.policy();
    if (p) this.storage.clear(p);
    this.retained.set(null);
    this.merging = false;
    this.pendingClaim = false;
    this.seen.clear();
  }
  private acceptPolicy(p: MeasurementPolicy) {
    const old = this.policy();
    if (old?.scope_key === p.scope_key && p.notice_version < old.notice_version) return;
    const retained = this.retained();
    if (old && old.scope_key !== p.scope_key && retained)
      this.storage.queueStop(retained);
    if (
      old &&
      (old.scope_key !== p.scope_key || old.notice_version !== p.notice_version || !p.enabled)
    ) {
      this.clearCapability();
      this.viewRequest?.unsubscribe();
    }
    this.policy.set(p);
    this.choice.set(this.storage.choice(p));
    if (!p.enabled || this.choice() === 'off') this.clearCapability();
  }
  private failed(error: unknown) {
    this.busy.set(false);
    this.unavailable.set(true);
    const data = (error as { error?: { data?: { policy?: unknown } } })?.error?.data;
    if (data?.policy) {
      try {
        this.acceptPolicy(policy(data.policy));
      } catch {
        this.clearCapability();
      }
    }
  }
  manage() {
    this.open.set(true);
    if (!this.busy()) this.refresh();
  }
  load() {
    if (this.loaded) return;
    this.loaded = true;
    this.refresh();
  }
  refresh() {
    const version = ++this.epoch;
    this.request?.unsubscribe();
    this.busy.set(true);
    this.request = this.api.policy().subscribe({
      next: (p) => {
        if (version !== this.epoch) return;
        this.acceptPolicy(p);
        this.syncStops();
        this.retryStopsWithPolicy(p);
        if (this.stopPending() && this.choice() === 'off') this.open.set(true);
        this.busy.set(false);
        this.unavailable.set(false);
        const saved = this.storage.read(p);
        if (p.enabled && this.choice() === 'allowed' && saved?.pending_claim) {
          this.retained.set(saved);
          this.pendingClaim = true;
          if (this.context() !== 'guest') this.confirmClaim();
        } else if (
          p.enabled &&
          this.choice() === 'allowed' &&
          saved &&
          saved.context === this.context()
        ) {
          this.retained.set(saved);
          this.validateCurrent(saved, version);
        } else {
          this.clearCapability();
          this.observeVisible();
        }
      },
      error: (e) => {
        if (version === this.epoch) this.failed(e);
      },
    });
  }
  allow() {
    const p = this.policy();
    if (!p?.enabled || this.busy() || this.stopPending()) return;
    this.storage.choose(p, 'allowed');
    this.choice.set('allowed');
    this.open.set(false);
    this.ensureAdmission();
  }
  withdraw(writeChoice = true) {
    const p = this.policy();
    const old = this.retained();
    ++this.epoch;
    this.request?.unsubscribe();
    this.viewRequest?.unsubscribe();
    if (p && writeChoice) this.storage.choose(p, 'off');
    this.choice.set('off');
    this.clearCapability();
    this.busy.set(false);
    this.open.set(true);
    if (old) this.queueStop(old);
    else {
      this.syncStops();
      this.retryStops();
    }
  }
  headers(): Record<string, string> {
    const p = this.policy(),
      r = this.retained();
    if (
      this.contextSettled() &&
      !this.stopPending() &&
      !this.merging &&
      !this.pendingClaim &&
      p?.enabled &&
      this.choice() === 'allowed' &&
      this.storage.choice(p) === 'allowed' &&
      r &&
      r.context === this.context() &&
      r.scope_key === p.scope_key &&
      r.notice_version === p.notice_version &&
      Date.parse(r.expires_at) > Date.now()
    )
      return { 'X-Shopping-Journey': r.token };
    return {};
  }
  trackSearchClick(proof: string, productId: number): void {
    const token = this.headers()['X-Shopping-Journey'];
    if (token) {
      this.api.searchClick(proof, productId, token).subscribe({ error: () => {} });
    }
  }

  trackBanner(
    id: number,
    placement: BannerPlacement,
    viewId: string,
    event: 'impression' | 'click',
  ): boolean {
    const token = this.headers()['X-Shopping-Journey'];
    if (!token) return false;

    this.api.bannerEvent(id, placement, viewId, event, token).subscribe({ error: () => {} });
    return true;
  }

  showProduct(id: number | null) {
    this.visible = id;
    this.observeVisible();
  }
  clearProduct(id: number) {
    if (this.visible === id) {
      this.visible = null;
      this.viewRequest?.unsubscribe();
    }
  }
  private observeVisible() {
    if (!this.visible || this.busy() || this.merging || this.pendingClaim || this.stopPending())
      return;
    const token = this.headers()['X-Shopping-Journey'];
    if (!token) {
      if (this.policy()?.enabled && this.choice() === 'allowed') this.ensureAdmission();
      return;
    }
    const key = token + ':' + this.visible;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const version = this.epoch;
    this.viewRequest = this.api.view(this.visible, crypto.randomUUID(), token).subscribe({
      error: (e) => {
        if (version === this.epoch) this.failed(e);
      },
    });
  }
  private ensureAdmission() {
    const p = this.policy();
    if (
      !p?.enabled ||
      !this.contextSettled() ||
      this.choice() !== 'allowed' ||
      this.busy() ||
      this.merging ||
      this.pendingClaim ||
      this.stopPending()
    )
      return;
    if (this.headers()['X-Shopping-Journey']) {
      this.observeVisible();
      return;
    }
    const version = this.epoch;
    this.busy.set(true);
    this.request = this.api.admit(p.notice_version).subscribe({
      next: (r) => {
        if (version !== this.epoch || this.choice() !== 'allowed') return;
        this.acceptPolicy(r.policy);
        if (this.choice() !== 'allowed' || !r.policy.enabled) {
          this.busy.set(false);
          return;
        }
        const retained = {
          token: r.token,
          admitted_at: r.admitted_at,
          expires_at: r.expires_at,
          scope_key: r.policy.scope_key,
          notice_version: r.policy.notice_version,
          context: this.context(),
        };
        this.storage.save(r.policy, retained);
        this.retained.set(retained);
        this.busy.set(false);
        this.unavailable.set(false);
        this.observeVisible();
      },
      error: (e) => {
        if (version === this.epoch) this.failed(e);
      },
    });
  }
  private validateCurrent(r: StoredMeasurement, version: number) {
    this.busy.set(true);
    this.request = this.api.current(r.token).subscribe({
      next: (current) => {
        if (version !== this.epoch) return;
        this.acceptPolicy(current.policy);
        this.busy.set(false);
        if (current.choice !== 'allowed' || current.status !== 'active') {
          this.clearCapability();
          return;
        }
        this.observeVisible();
      },
      error: (e) => {
        if (version === this.epoch) {
          this.clearCapability();
          this.queueStop(r);
          this.failed(e);
        }
      },
    });
  }
  /** Called synchronously by the real merge operation after JWT issuance, never by sign-in alone. */
  prepareVerifiedMerge(): Record<string, string> {
    const p = this.policy(),
      r = this.retained();
    if (
      p?.enabled &&
      this.choice() === 'allowed' &&
      r &&
      r.context === 'guest' &&
      !this.pendingClaim &&
      this.context() !== 'guest' &&
      Date.parse(r.expires_at) > Date.now()
    ) {
      this.merging = true;
      this.observedContext = this.context();
      return { 'X-Shopping-Journey': r.token };
    }
    return this.headers();
  }
  completeVerifiedMerge(): Observable<void> {
    const r = this.retained();
    if (!this.merging || !r) return of(undefined);
    const version = this.epoch;
    return this.api.current(r.token).pipe(
      map((current) => {
        if (version !== this.epoch) return;
        this.acceptPolicy(current.policy);
        if (
          current.choice === 'allowed' &&
          current.status === 'active' &&
          this.choice() === 'allowed'
        ) {
          const retained = { ...r, context: this.context() };
          this.storage.save(current.policy, retained);
          this.retained.set(retained);
          this.merging = false;
        } else this.clearCapability();
      }),
      catchError(() => {
        this.clearCapability();
        this.queueStop(r);
        return of(undefined);
      }),
    );
  }
  cancelVerifiedMerge() {
    if (this.merging) {
      const old = this.retained();
      this.clearCapability();
      if (old) this.queueStop(old);
    }
  }
  completeClaim() {
    ++this.epoch;
    this.request?.unsubscribe();
    this.viewRequest?.unsubscribe();
    this.busy.set(false);
    const p = this.policy(),
      r = this.retained();
    if (p && r && this.choice() === 'allowed') {
      this.pendingClaim = true;
      const retained = { ...r, pending_claim: true };
      this.storage.save(p, retained);
      this.retained.set(retained);
      if (this.context() !== 'guest') this.confirmClaim();
    } else this.clearCapability();
  }
  /** An OTP claim alone does not sign in. Only a later actual JWT can confirm this pending slot. */
  private confirmClaim() {
    const p = this.policy(),
      r = this.retained();
    if (!p || !r || !this.pendingClaim || this.context() === 'guest') return;
    const version = this.epoch;
    this.busy.set(true);
    this.request = this.api.current(r.token).subscribe({
      next: (current) => {
        if (version !== this.epoch) return;
        this.acceptPolicy(current.policy);
        this.busy.set(false);
        if (
          current.choice === 'allowed' &&
          current.status === 'active' &&
          this.choice() === 'allowed' &&
          current.policy.scope_key === r.scope_key &&
          current.policy.notice_version === r.notice_version
        ) {
          this.pendingClaim = false;
          const retained = { ...r, pending_claim: false, context: this.context() };
          this.storage.save(current.policy, retained);
          this.retained.set(retained);
          this.observedContext = this.context();
          this.observeVisible();
        } else {
          this.clearCapability();
          this.queueStop(r);
        }
      },
      error: () => {
        if (version === this.epoch) {
          this.busy.set(false);
          this.clearCapability();
          this.queueStop(r);
        }
      },
    });
  }
  private queueStop(value: StoredMeasurement) {
    if (!this.storage.queueStop(value)) this.stopStorageUnavailable.set(true);
    this.syncStops();
    this.retryStops();
  }
  private syncStops() {
    const p = this.policy();
    if (this.stopExpiry) clearTimeout(this.stopExpiry);
    const pending = p ? this.storage.pendingStops(p.scope_key) : [];
    this.stopPending.set(pending.length > 0);
    if (pending.length)
      this.stopExpiry = setTimeout(
        () => this.syncStops(),
        Math.max(1, Math.min(...pending.map((r) => Date.parse(r.expires_at))) - Date.now() + 1),
      );
  }
  /** Revalidate the resolved tenant before replaying even a queued stop capability. */
  retryStops() {
    if (!this.policy() || this.retryingStop()) return;
    this.retryingStop.set(true);
    this.stopRequest = this.api.policy().subscribe({
      next: (fresh) => {
        this.retryingStop.set(false);
        this.acceptPolicy(fresh);
        this.syncStops();
        this.retryStopsWithPolicy(fresh);
      },
      error: () => {
        this.retryingStop.set(false);
        this.syncStops();
        if (this.stopPending()) this.open.set(true);
      },
    });
  }
  private retryStopsWithPolicy(p: MeasurementPolicy) {
    if (this.retryingStop() || this.policy()?.scope_key !== p.scope_key) return;
    const pending = this.storage.pendingStops(p.scope_key).slice(0, 8);
    this.syncStops();
    if (!pending.length) return;
    this.retryingStop.set(true);
    this.stopRequest = from(pending)
      .pipe(
        concatMap((stop) => {
          if (this.policy()?.scope_key !== stop.scope_key) return of(undefined);
          return this.api.revoke(stop.token).pipe(
            timeout(10000),
            map((fresh) => {
              if (fresh.scope_key === stop.scope_key) {
                this.storage.forgetStop(stop);
                if (this.policy()?.scope_key === fresh.scope_key) this.acceptPolicy(fresh);
              }
              return undefined;
            }),
            catchError(() => of(undefined)),
          );
        }),
        finalize(() => {
          this.retryingStop.set(false);
          this.syncStops();
          if (this.stopPending()) this.open.set(true);
        }),
      )
      .subscribe();
  }
}
