import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowRight, Eye, EyeOff, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { finalize, map } from 'rxjs';

import { DEFAULT_CUSTOMER_AUTH_CONFIG, ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FieldErrorComponent } from '../../commerce-common/field-error.component';
import { touchAll } from '../../commerce-common/form.utils';
import { provideLucideIcons } from '@shared/icons';

/**
 * Identity (email or phone) + password. Honours `?returnUrl=` set by
 * `authGuard`. There is no registration screen: accounts are created by the
 * store (see `auth.noRegistration`).
 */
@Component({
  selector: 'app-sign-in',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowRight, Eye, EyeOff, TriangleAlert })],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignInComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly authConfig = toSignal(inject(ReferenceApi).customerAuthConfig(), {
    initialValue: DEFAULT_CUSTOMER_AUTH_CONFIG,
  });
  readonly identityMode = computed(() => {
    const config = this.authConfig();
    return !config.phoneLogin ? 'email' : config.dualLogin ? 'both' : 'phone';
  });

  readonly form = this.fb.group({
    identity: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  readonly submitting = signal(false);
  readonly showPassword = signal(false);
  readonly formError = signal<string | null>(null);
  readonly returnUrl = toSignal(
    this.route.queryParamMap.pipe(map((params) => safeReturnUrl(params.get('returnUrl')))),
    { initialValue: '/account' },
  );

  submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .login(this.form.getRawValue())
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.show('auth.welcomeBack');
          void this.router.navigateByUrl(this.returnUrl());
        },
        error: (error: unknown) => this.handleError(error),
      });
  }

  /**
   * TODO(oauth): wire the Google Identity Services / Sign in with Apple SDKs
   * and pass the id token they return. Until then the click posts a placeholder
   * token so the round-trip and error copy can be exercised end to end.
   */
  social(provider: 'google' | 'apple'): void {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .socialLogin({ provider, token: `placeholder-${provider}-token` })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => void this.router.navigateByUrl(this.returnUrl()),
        error: (error: unknown) => this.handleError(error, 'auth.socialUnavailable'),
      });
  }

  private handleError(error: unknown, fallbackKey = 'auth.invalidCredentials'): void {
    const unmapped = mapLaravelErrorsToForm(error, this.form);
    if (unmapped.length) {
      this.formError.set(unmapped[0] ?? null);
      return;
    }
    const status = (error as { status?: number } | null)?.status;
    if (status === 422 || status === 401 || status === 403) {
      this.formError.set(fallbackKey);
    }
  }
}

/** Only same-origin paths may be used as a return target. */
function safeReturnUrl(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/auth')) {
    return '/account';
  }
  return value;
}
