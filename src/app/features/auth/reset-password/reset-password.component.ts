import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { finalize, map, startWith } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FieldErrorComponent } from '../../commerce-common/field-error.component';
import { passwordStrength, passwordsMatch, touchAll } from '../../commerce-common/form.utils';
import { ResetFlowStore } from '../reset-flow.store';
import { provideLucideIcons } from '@shared/icons';

const STRENGTH_LABELS = ['auth.strength.empty', 'auth.strength.weak', 'auth.strength.fair', 'auth.strength.good', 'auth.strength.strong'];

/** Step 3: new password + confirmation with the four-bar strength meter. */
@Component({
  selector: 'app-reset-password',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowLeft, ArrowRight, Eye, EyeOff, TriangleAlert })],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly flow = inject(ResetFlowStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = this.fb.group(
    {
      password: ['', [Validators.required, Validators.minLength(8)]],
      password_confirmation: ['', [Validators.required]],
    },
    { validators: [passwordsMatch] },
  );

  readonly bars = [0, 1, 2, 3];
  readonly showPassword = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly strength = toSignal(
    this.form.controls.password.valueChanges.pipe(startWith(''), map((value) => passwordStrength(value))),
    { initialValue: 0 },
  );
  readonly strengthLabel = computed(() => STRENGTH_LABELS[this.strength()] ?? STRENGTH_LABELS[0]);

  constructor() {
    if (!this.flow.hasIdentity() || !this.flow.hasCode()) {
      void this.router.navigate(['/auth/forgot']);
    }
  }

  submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const { password, password_confirmation } = this.form.getRawValue();
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .resetPassword({ identity: this.flow.identity(), code: this.flow.code(), password, password_confirmation })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.flow.clear();
          this.toast.show('auth.passwordReset', { tone: 'success' });
          void this.router.navigate(['/auth/sign-in']);
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          this.formError.set(unmapped[0] ?? message ?? null);
        },
      });
  }
}
