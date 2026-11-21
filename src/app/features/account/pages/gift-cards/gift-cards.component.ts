import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { MoneyApi } from '@core/api/money.api';
import { Pagination } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { isZeroMoney } from '@domain/money';
import { GiftCard, GiftCardPurchase, GiftCardValidation } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

/** Tilt cards for each gift card + validate / claim form. */
@Component({
  selector: 'app-account-gift-cards',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    PageNavComponent,
    EmptyStateComponent,
    IconComponent,
  ],
  templateUrl: './gift-cards.component.html',
  styleUrl: './gift-cards.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiftCardsComponent {
  private readonly api = inject(MoneyApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly cartApi = inject(CartApi);
  protected readonly cart = inject(CartStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private listRequest?: Subscription;
  private detailRequest?: Subscription;
  private purchasesRequest?: Subscription;

  readonly cards = signal<GiftCard[]>([]);
  readonly loading = signal(true);
  readonly listFailed = signal(false);
  readonly pagination = signal<Pagination | null>(null);
  protected requestedPage = 1;
  readonly purchases = signal<GiftCardPurchase[]>([]);
  readonly purchasesPagination = signal<Pagination | null>(null);
  protected requestedPurchasesPage = 1;
  readonly purchasesLoading = signal(false);
  readonly purchasesFailed = signal(false);
  readonly selected = signal<GiftCard | null>(null);
  readonly detailLoading = signal(false);
  readonly detailFailed = signal(false);
  readonly applying = signal(false);
  readonly validating = signal(false);
  readonly claiming = signal(false);
  readonly validation = signal<GiftCardValidation | null>(null);
  readonly codeControl: FormControl<string> = this.fb.control('', [
    Validators.required,
    Validators.minLength(12),
  ]);

  constructor() {
    effect(() => {
      const scope = this.store.scope();
      untracked(() => {
        this.listRequest?.unsubscribe();
        this.detailRequest?.unsubscribe();
        this.purchasesRequest?.unsubscribe();
        this.cards.set([]);
        this.purchases.set([]);
        this.selected.set(null);
        this.validation.set(null);
        this.codeControl.reset();
        this.pagination.set(null);
        this.purchasesPagination.set(null);
        this.listFailed.set(false);
        this.purchasesFailed.set(false);
        if (scope) {
          this.load(1);
          this.loadPurchases(1);
        }
      });
    });
    this.codeControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.validation.set(null));
  }

  validate(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.validating.set(true);
    const code = this.codeControl.value.trim();
    // The server requires a 3-letter currency; never guess one — without a
    // known currency the code cannot be validated.
    const currency =
      this.cart.cart()?.currency ??
      this.store.primaryWallet()?.currency?.code ??
      this.cards()[0]?.currency;
    if (!currency) {
      this.validating.set(false);
      this.validation.set({ usable: false });
      return;
    }
    this.store.request(this.api.validateGiftCard(code, currency))
      .pipe(
        finalize(() => this.validating.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (this.codeControl.value.trim() === code) this.validation.set(result ?? { usable: false });
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          if (this.codeControl.value.trim() === code) this.validation.set({ usable: false, message });
        },
      });
  }

  claim(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.claiming.set(true);
    this.store
      .request(this.api.claimGiftCard(this.codeControl.value.trim()))
      .pipe(
        finalize(() => this.claiming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.codeControl.setValue('');
          this.validation.set(null);
          this.toast.show('account.giftCardClaimed', { tone: 'success' });
          this.load(1);
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.toast.show(message ?? 'account.giftCardRejected', {
            translate: !message,
            tone: 'danger',
          });
        },
      });
  }

  isDepleted(card: GiftCard): boolean {
    return card.status !== 'active' || isZeroMoney(card.current_balance);
  }

  canApply(card: GiftCard): boolean {
    const cart = this.cart.cart();
    return !this.isDepleted(card) && !!cart?.items.length && cart.currency_id === card.currency_id;
  }

  apply(card: GiftCard): void {
    if (!this.canApply(card) || this.applying()) return;
    this.applying.set(true);
    this.cart
      .apply(this.cartApi.applyOwnedGiftCard(card.public_id))
      .pipe(
        finalize(() => this.applying.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          void this.router.navigate(['/cart']);
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.toast.show(message ?? 'cart.giftCardRejected', {
            translate: !message,
            tone: 'danger',
          });
        },
      });
  }

  showHistory(card: GiftCard): void {
    this.detailRequest?.unsubscribe();
    if (this.selected()?.public_id === card.public_id && !this.detailFailed()) {
      this.selected.set(null);
      return;
    }
    this.selected.set(card);
    this.detailLoading.set(true);
    this.detailFailed.set(false);
    this.detailRequest = this.store
      .request(this.api.giftCard(card.public_id))
      .pipe(
        finalize(() => this.detailLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (detail) => (detail ? this.selected.set(detail) : this.detailFailed.set(true)),
        error: () => this.detailFailed.set(true),
      });
  }

  load(page: number): void {
    this.listRequest?.unsubscribe();
    this.requestedPage = page;
    this.loading.set(true);
    this.listFailed.set(false);
    this.listRequest = this.store
      .request(this.api.giftCards({ per_page: 20, page }))
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (!result.items.some((card) => card.public_id === this.selected()?.public_id)) {
            this.detailRequest?.unsubscribe();
            this.selected.set(null);
          }
          this.cards.set(result.items);
          this.pagination.set(result.pagination);
        },
        error: () => this.listFailed.set(true),
      });
  }

  loadPurchases(page: number): void {
    this.purchasesRequest?.unsubscribe();
    this.requestedPurchasesPage = page;
    this.purchasesLoading.set(true);
    this.purchasesFailed.set(false);
    this.purchasesRequest = this.store
      .request(this.api.giftCardPurchases({ per_page: 10, page }))
      .pipe(
        finalize(() => this.purchasesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          this.purchases.set(result.items);
          this.purchasesPagination.set(result.pagination);
        },
        error: () => this.purchasesFailed.set(true),
      });
  }
}
