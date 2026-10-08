import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Plus } from 'lucide-angular';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { ToastService } from '@core/notifications/toast.service';
import { WalletLedgerEntry } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { CountUpDirective, RevealDirective, TiltDirective } from '@shared/effects';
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
    CountUpDirective,
    RevealDirective,
    TiltDirective,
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
  readonly wallet = this.store.primaryWallet;
  readonly ledger = signal<WalletLedgerEntry[]>([]);
  readonly ledgerLoading = signal(false);
  readonly claiming = signal(false);
  readonly codeControl: FormControl<string> = this.fb.control('', [Validators.required, Validators.minLength(6)]);
  readonly maskedId = computed(() => {
    const id = this.wallet()?.public_id ?? '';
    return id.length > 12 ? `${id.slice(0, 8)}-…-${id.slice(-4)}` : id;
  });

  constructor() {
    this.store.loadWallet();
    effect(() => {
      const account = this.wallet();
      if (account && this.ledgerFor() !== account.public_id) {
        this.ledgerFor.set(account.public_id);
        this.loadLedger(account.public_id);
      }
    });
  }

  claim(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.claiming.set(true);
    this.api
      .claimGiftCard(this.codeControl.value.trim())
      .pipe(
        finalize(() => this.claiming.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.codeControl.setValue('');
          this.toast.show('account.giftCardClaimed', { tone: 'success' });
          this.store.loadWallet(true);
          const id = this.wallet()?.public_id;
          if (id) {
            this.loadLedger(id);
          }
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.toast.show(message ?? 'account.giftCardRejected', { translate: !message, tone: 'danger' });
        },
      });
  }

  isCredit(entry: WalletLedgerEntry): boolean {
    return entry.direction === 'credit' || (!entry.direction && !entry.amount.startsWith('-'));
  }

  private loadLedger(publicId: string): void {
    this.ledgerLoading.set(true);
    this.api
      .walletLedger(publicId, { per_page: 20 })
      .pipe(
        finalize(() => this.ledgerLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (page) => this.ledger.set(page.items), error: () => undefined });
  }
}
