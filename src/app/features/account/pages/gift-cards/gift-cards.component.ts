import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Plus } from 'lucide-angular';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { ToastService } from '@core/notifications/toast.service';
import { GiftCard, GiftCardValidation } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { RevealDirective, RevealStaggerDirective, TiltDirective } from '@shared/effects';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

/** Tilt cards for each gift card + validate / claim form. */
@Component({
  selector: 'app-account-gift-cards',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    SkeletonComponent,
    EmptyStateComponent,
    RevealDirective,
    RevealStaggerDirective,
    TiltDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Plus })],
  templateUrl: './gift-cards.component.html',
  styleUrl: './gift-cards.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiftCardsComponent {
  private readonly api = inject(MoneyApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly cards = signal<GiftCard[]>([]);
  readonly loading = signal(true);
  readonly validating = signal(false);
  readonly claiming = signal(false);
  readonly validation = signal<GiftCardValidation | null>(null);
  readonly codeControl: FormControl<string> = this.fb.control('', [Validators.required, Validators.minLength(6)]);

  constructor() {
    this.load();
    this.codeControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.validation.set(null));
  }

  validate(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.validating.set(true);
    const currency = this.store.primaryWallet()?.currency ?? this.cards()[0]?.currency ?? 'EGP';
    this.api
      .validateGiftCard(this.codeControl.value.trim(), currency)
      .pipe(
        finalize(() => this.validating.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => this.validation.set(result ?? { valid: false }),
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.validation.set({ valid: false, message: message ?? undefined });
        },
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
          this.validation.set(null);
          this.toast.show('account.giftCardClaimed', { tone: 'success' });
          this.store.loadWallet(true);
          this.load();
        },
        error: (error: unknown) => {
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.toast.show(message ?? 'account.giftCardRejected', { translate: !message, tone: 'danger' });
        },
      });
  }

  isDepleted(card: GiftCard): boolean {
    return /depleted|used|redeemed|expired|inactive/i.test(card.status) || Number(card.current_balance) === 0;
  }

  private load(): void {
    this.loading.set(true);
    this.api
      .giftCards({ per_page: 20 })
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (page) => this.cards.set(page.items), error: () => undefined });
  }
}
