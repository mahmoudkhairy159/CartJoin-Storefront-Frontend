import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { UNKNOWN_CUSTOMER_AUTH_CAPABILITIES } from '@core/api/customer-auth-capabilities';
import { ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { RESET_CODE_LENGTH, ResetFlowStore } from '../reset-flow.store';
import { IconComponent } from '@shared/icons';

/**
 * Step 2: six OTP boxes that auto-advance, accept a pasted code and move
 * back on Backspace. `POST auth/reset-password/verify-code {identity, code}`.
 */
@Component({
  selector: 'app-verify-code',
  imports: [RouterLink, TranslatePipe, IconComponent],
  templateUrl: './verify-code.component.html',
  styleUrl: './verify-code.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerifyCodeComponent implements OnDestroy {
  private readonly reference = inject(ReferenceApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly boxes = viewChildren<ElementRef<HTMLInputElement>>('box');
  private readonly authConfig = toSignal(this.reference.customerAuthConfig(), {
    initialValue: UNKNOWN_CUSTOMER_AUTH_CAPABILITIES,
  });
  private cooldownTimer: ReturnType<typeof setInterval> | null = null;

  readonly flow = inject(ResetFlowStore);
  readonly slots = Array.from({ length: RESET_CODE_LENGTH }, (_, index) => index);
  readonly digits = signal<string[]>(Array.from({ length: RESET_CODE_LENGTH }, () => ''));
  readonly code = computed(() => this.digits().join(''));
  readonly complete = computed(() => this.code().length === RESET_CODE_LENGTH);
  readonly submitting = signal(false);
  readonly resending = signal(false);
  readonly cooldown = signal(0);
  readonly error = signal<string | null>(null);

  constructor() {
    if (!this.flow.hasIdentity()) {
      void this.router.navigate(['/auth/forgot']);
    }
  }

  ngOnDestroy(): void {
    this.stopCooldown();
  }

  onInput(index: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.replace(/\D/g, '');
    if (value.length > 1) {
      this.fill(value, index);
      return;
    }
    this.setDigit(index, value);
    input.value = value;
    if (value && index < RESET_CODE_LENGTH - 1) {
      this.focus(index + 1);
    }
    if (this.complete()) {
      this.submit();
    }
  }

  onKeydown(index: number, event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    if (event.key === 'Backspace' && !input.value && index > 0) {
      event.preventDefault();
      this.setDigit(index - 1, '');
      this.focus(index - 1);
    } else if (event.key === 'ArrowLeft' && index > 0) {
      this.focus(index - 1);
    } else if (event.key === 'ArrowRight' && index < RESET_CODE_LENGTH - 1) {
      this.focus(index + 1);
    }
  }

  onPaste(index: number, event: ClipboardEvent): void {
    event.preventDefault();
    const pasted = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
    if (!pasted) {
      return;
    }
    this.fill(pasted, index);
    this.toast.show('auth.codePasted');
  }

  submit(): void {
    if (this.submitting() || !this.flow.hasIdentity()) {
      return;
    }
    if (!this.complete()) {
      this.error.set('auth.codeIncomplete');
      return;
    }
    const code = this.code();
    this.submitting.set(true);
    this.error.set(null);
    this.auth
      .verifyCode({ identity: this.flow.identity(), code })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.flow.verified(code);
          this.toast.show('auth.codeVerified');
          void this.router.navigate(['/auth/reset']);
        },
        error: (err: unknown) => {
          const response = err as { status?: number; error?: { message?: string } } | null;
          this.error.set(response?.status === 429 ? 'auth.tooManyAttempts' : response?.error?.message || 'auth.codeInvalid');
          this.digits.set(Array.from({ length: RESET_CODE_LENGTH }, () => ''));
          this.boxes().forEach((box) => (box.nativeElement.value = ''));
          this.focus(0);
        },
      });
  }

  resend(): void {
    if (this.resending() || this.cooldown() > 0 || !this.flow.hasIdentity()) {
      return;
    }
    this.resending.set(true);
    this.error.set(null);
    this.auth
      .resendCode({ identity: this.flow.identity() })
      .pipe(
        finalize(() => this.resending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.show('auth.codeResent');
          this.startCooldown();
        },
        error: (error: unknown) => {
          const status = (error as { status?: number } | null)?.status;
          this.error.set(status === 429 ? 'auth.tooManyAttempts' : 'auth.codeDeliveryUnavailable');
          if (error instanceof HttpErrorResponse && status === 429) {
            this.startCooldown(error.headers.get('Retry-After'));
          }
        },
      });
  }

  private fill(value: string, from: number): void {
    const next = [...this.digits()];
    let cursor = from;
    for (const char of value.slice(0, RESET_CODE_LENGTH - from)) {
      next[cursor] = char;
      const box = this.boxes()[cursor];
      if (box) {
        box.nativeElement.value = char;
      }
      cursor += 1;
    }
    this.digits.set(next);
    this.focus(Math.min(cursor, RESET_CODE_LENGTH - 1));
    if (this.complete()) {
      this.submit();
    }
  }

  private setDigit(index: number, value: string): void {
    this.digits.update((digits) => digits.map((digit, i) => (i === index ? value : digit)));
  }

  private focus(index: number): void {
    const box = this.boxes()[index];
    box?.nativeElement.focus();
    box?.nativeElement.select();
  }

  private startCooldown(retryAfter: string | null = null): void {
    this.stopCooldown();
    const reportedSeconds = retryAfter !== null && /^\d+$/.test(retryAfter)
      ? Number(retryAfter)
      : NaN;
    const seconds = Number.isSafeInteger(reportedSeconds)
      ? reportedSeconds
      : this.authConfig().recoveryCooldownSeconds ?? 0;
    this.cooldown.set(seconds);
    if (seconds === 0) {
      return;
    }
    this.cooldownTimer = setInterval(() => {
      const remaining = this.cooldown() - 1;
      this.cooldown.set(Math.max(0, remaining));
      if (remaining <= 0) {
        this.stopCooldown();
      }
    }, 1000);
  }

  private stopCooldown(): void {
    if (this.cooldownTimer) {
      clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }
}
