import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { Pagination } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { WalletCashback, WalletLedgerEntry } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

/** Tilt card with glare + count-up balance, gift-card claim, ledger. */
@Component({
  selector: 'app-account-wallet',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    EmptyStateComponent,
    PageNavComponent,
  ],
  templateUrl: './wallet.component.html',
  styleUrl: './wallet.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WalletComponent {
  private readonly api = inject(MoneyApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ledgerFor = signal<string | null>(null);

  readonly store = inject(AccountStore);
  readonly selectedId = signal('');
  readonly wallet = computed(() => this.store.wallets().find(a => a.public_id === this.selectedId()) ?? this.store.wallets()[0] ?? null);
  readonly ledgerPagination = signal<Pagination | null>(null);
  readonly ledgerError = signal(false);
  private ledgerRequest = 0;
  readonly ledger = signal<WalletLedgerEntry[]>([]);
  readonly ledgerLoading = signal(false);
  readonly cashback = signal<WalletCashback[]>([]);
  readonly cashbackPagination = signal<Pagination | null>(null);
  readonly cashbackLoading = signal(false);
  readonly cashbackError = signal(false);
  private cashbackRequest = 0;
  readonly claiming = signal(false);
  readonly codeControl: FormControl<string> = this.fb.control('', [
    Validators.required,
    Validators.minLength(12),
  ]);
  readonly maskedId = computed(() => {
    const id = this.wallet()?.public_id ?? '';
    return id.length > 12 ? `${id.slice(0, 8)}-…-${id.slice(-4)}` : id;
  });

  constructor() {
    effect(() => {
      const scope = this.store.scope();
      untracked(() => {
        ++this.ledgerRequest;
        ++this.cashbackRequest;
        this.ledger.set([]);
        this.ledgerFor.set(null);
        this.selectedId.set('');
        this.ledgerPagination.set(null);
        this.cashbackPagination.set(null);
        this.cashbackLoading.set(false);
        this.cashback.set([]);
        this.cashbackError.set(false);
        this.ledgerLoading.set(false);
        this.ledgerError.set(false);
        if (scope) { this.store.loadWallet(); this.loadCashback(1); }
      });
    });
    effect(() => {
      const account = this.wallet();
      if (account && this.ledgerFor() !== account.public_id) {
        this.ledgerFor.set(account.public_id);
        this.ledger.set([]);
        this.ledgerPagination.set(null);
        this.loadPage(1);
      }
    });
  }

  loadCashback(page: number): void {
    const request = ++this.cashbackRequest;
    this.cashbackError.set(false);
    this.cashbackLoading.set(true);
    this.store.request(this.api.cashback(page)).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (request === this.cashbackRequest) this.cashbackLoading.set(false); }),
    ).subscribe({
      next: data => {
        if (request !== this.cashbackRequest) return;
        this.cashback.set(data?.items ?? []);
        this.cashbackPagination.set(data.pagination);
      },
      error: () => { if (request === this.cashbackRequest) this.cashbackError.set(true); },
    });
  }

  currencyCode(currencyId: number): string {
    return this.store.wallets().find(account => account.currency?.id === currencyId)?.currency?.code ?? '#' + currencyId;
  }

  claim(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.claiming.set(true);
    this.store.request(this.api.claimGiftCard(this.codeControl.value.trim()))
      .pipe(
        finalize(() => this.claiming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.codeControl.setValue('');
          this.toast.show('account.giftCardClaimed', { tone: 'success' });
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

  isCredit(entry: WalletLedgerEntry): boolean {
    return entry.direction === 'credit';
  }

  loadPage(page: number): void {
    const publicId = this.wallet()?.public_id;
    if (!publicId) return;
    const request = ++this.ledgerRequest;
    this.ledgerError.set(false);
    this.ledgerLoading.set(true);
    this.store.request(this.api.walletLedger(publicId, { page, per_page: 20 })).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        if (request !== this.ledgerRequest || this.wallet()?.public_id !== publicId) return;
        this.ledger.set(response.items);
        this.ledgerPagination.set(response.pagination);
        this.ledgerLoading.set(false);
      },
      error: () => {
        if (request !== this.ledgerRequest) return;
        this.ledgerError.set(true);
        this.ledgerLoading.set(false);
      }
    });
  }
}
