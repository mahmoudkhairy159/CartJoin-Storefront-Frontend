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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowLeft, ArrowRight, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { finalize } from 'rxjs';

import { ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { provideLucideIcons } from '@shared/icons';
import { ResetFlowStore } from '../reset-flow.store';

const CODE_LENGTH = 6;

/**
 * Step 2: six OTP boxes that auto-advance, accept a pasted code and move
 * back on Backspace. `POST auth/reset-password/verify-code {identity, code}`.
 */
@Component({
  selector: 'app-verify-code',
  imports: [RouterLink, TranslatePipe, LucideAngularModule],
  providers: [provideLucideIcons({ ArrowLeft, ArrowRight, TriangleAlert })],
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
  private resendCooldownSeconds = 60;
  private cooldownTimer: ReturnType<typeof setInterval> | null = null;

  readonly flow = inject(ResetFlowStore);
  readonly slots = Array.from({ length: CODE_LENGTH }, (_, index) => index);
  readonly digits = signal<string[]>(Array.from({ length: CODE_LENGTH }, () => ''));
  readonly code = computed(() => this.digits().join(''));
  readonly complete = computed(() => this.code().length === CODE_LENGTH);
  readonly submitting = signal(false);
  readonly resending = signal(false);
  readonly cooldown = signal(0);
  readonly error = signal<string | null>(null);

  constructor() {
    if (!this.flow.hasIdentity()) {
      void this.router.navigate(['/auth/forgot']);
      return;
    }

    this.reference.otpResendCooldown().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (seconds) => { this.resendCooldownSeconds = seconds; },
      error: () => undefined,
    });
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
    if (value && index < CODE_LENGTH - 1) {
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
    } else if (event.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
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
          const message = (err as { error?: { message?: string } } | null)?.error?.message;
          this.error.set(message || 'auth.codeInvalid');
          this.digits.set(Array.from({ length: CODE_LENGTH }, () => ''));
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
        error: () => undefined,
      });
  }

  private fill(value: string, from: number): void {
    const next = [...this.digits()];
    let cursor = from;
    for (const char of value.slice(0, CODE_LENGTH - from)) {
      next[cursor] = char;
      const box = this.boxes()[cursor];
      if (box) {
        box.nativeElement.value = char;
      }
      cursor += 1;
    }
    this.digits.set(next);
    this.focus(Math.min(cursor, CODE_LENGTH - 1));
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

  private startCooldown(): void {
    this.stopCooldown();
    this.cooldown.set(this.resendCooldownSeconds);
    if (this.resendCooldownSeconds === 0) {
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
