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
import { LucideAngularModule, Plus } from 'lucide-angular';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { ToastService } from '@core/notifications/toast.service';
import { WalletCashback, WalletLedgerEntry } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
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
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Plus })],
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
  readonly wallet = computed(() => this.store.wallets().find(a => a.public_id === this.selectedId()) ?? this.store.primaryWallet());
  readonly page = signal(1);
  readonly lastPage = signal(1);
  readonly ledgerError = signal(false);
  private ledgerRequest = 0;
  readonly ledger = signal<WalletLedgerEntry[]>([]);
  readonly ledgerLoading = signal(false);
  readonly cashback = signal<WalletCashback[]>([]);
  readonly cashbackPage = signal(1);
  readonly cashbackLastPage = signal(1);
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
        this.page.set(1);
        this.lastPage.set(1);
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
        this.loadPage(1);
      }
    });
  }

  loadCashback(page: number): void {
    const request = ++this.cashbackRequest;
    this.cashbackError.set(false);
    this.store.request(this.api.cashback(page)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: data => {
        if (request !== this.cashbackRequest) return;
        this.cashback.set(data?.items ?? []);
        this.cashbackPage.set(data?.current_page ?? page);
        this.cashbackLastPage.set(data?.last_page ?? 1);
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
    this.page.set(page);
    this.ledgerError.set(false);
    this.ledgerLoading.set(true);
    this.store.request(this.api.walletLedger(publicId, { page, per_page: 20 })).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        if (request !== this.ledgerRequest || this.wallet()?.public_id !== publicId) return;
        this.ledger.set(response.items);
        this.lastPage.set(response.pagination.last_page);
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
