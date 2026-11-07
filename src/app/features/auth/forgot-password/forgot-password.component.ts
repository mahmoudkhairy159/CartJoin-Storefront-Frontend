import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowLeft, ArrowRight, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { finalize } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FieldErrorComponent } from '../../commerce-common/field-error.component';
import { touchAll } from '../../commerce-common/form.utils';
import { ResetFlowStore } from '../reset-flow.store';
import { provideLucideIcons } from '@shared/icons';

/** Step 1 of the reset flow: `POST auth/forgot-password {identity}` → six-digit code. */
@Component({
  selector: 'app-forgot-password',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FieldErrorComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowLeft, ArrowRight, TriangleAlert })],
  templateUrl: './forgot-password.component.html',
  styleUrl: './forgot-password.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly flow = inject(ResetFlowStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = this.fb.group({ identity: [this.flow.identity(), [Validators.required]] });
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);

  submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const identity = this.form.getRawValue().identity.trim();
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .forgotPassword({ identity })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.flow.start(identity);
          this.toast.show('auth.codeSent');
          void this.router.navigate(['/auth/verify']);
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          this.formError.set(unmapped[0] ?? null);
        },
      });
  }
}
