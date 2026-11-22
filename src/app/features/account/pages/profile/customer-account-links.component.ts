import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, finalize } from 'rxjs';
import { AccountApi, CustomerGoogleLink, CustomerGoogleLinkFlow } from '@core/api/account.api';

@Component({
  selector: 'app-customer-account-links',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (google()?.available || google()?.linked) {
      <section class="co-sec">
        <h2>{{ 'account.identityActions.google' | translate }}</h2>
        @if (flow(); as pending) {
          <p>{{ 'account.identityActions.googleInstructions' | translate }}</p>
          <a class="btn sm ghost" [href]="pending.authorization_url" target="_blank" rel="noopener noreferrer">
            {{ 'account.identityActions.openGoogle' | translate }}
          </a>
          <button type="button" class="btn sm" [disabled]="busy()" (click)="confirm(pending.state)">
            {{ 'account.identityActions.confirmGoogle' | translate }}
          </button>
        } @else {
          <form (submit)="toggleLink(password, $event)">
            <label class="field">
              {{ 'account.currentPassword' | translate }}
              <input #password type="password" autocomplete="current-password" required maxlength="128" [disabled]="busy()" />
            </label>
            <button type="submit" class="btn sm" [disabled]="busy()">
              {{ (google()?.linked ? 'account.identityActions.unlink' : 'account.identityActions.link') | translate }}
            </button>
          </form>
        }
      </section>
    }
    <section class="co-sec">
      <h2>{{ 'account.identityActions.duplicate' | translate }}</h2>
      <p>{{ 'account.identityActions.duplicateInstructions' | translate }}</p>
      <form (submit)="prove(caseId.valueAsNumber, survivor.valueAsNumber, proof, $event)">
        <label class="field">{{ 'account.identityActions.caseId' | translate }}
          <input #caseId type="number" min="1" required [disabled]="busy()" />
        </label>
        <label class="field">{{ 'account.identityActions.survivor' | translate }}
          <input #survivor type="number" min="1" required [disabled]="busy()" />
        </label>
        <label class="field">{{ 'account.currentPassword' | translate }}
          <input #proof type="password" autocomplete="current-password" required maxlength="128" [disabled]="busy()" />
        </label>
        <button type="submit" class="btn sm" [disabled]="busy()">{{ 'account.identityActions.prove' | translate }}</button>
      </form>
    </section>
    @if (message()) { <p role="status">{{ message() | translate }}</p> }
  `,
})
export class CustomerAccountLinksComponent {
  private readonly api = inject(AccountApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly google = signal<CustomerGoogleLink | null>(null);
  readonly flow = signal<CustomerGoogleLinkFlow | null>(null);
  readonly busy = signal(false);
  readonly message = signal('');

  constructor() {
    this.api.googleLink().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (value) => this.google.set(value ?? null), error: () => undefined });
  }

  toggleLink(input: HTMLInputElement, event: Event): void {
    event.preventDefault();
    const password = input.value;
    input.value = '';
    if (!password) return;
    if (this.google()?.linked) {
      this.run(this.api.unlinkGoogle(password), () => this.linked(false));
    } else {
      this.run(this.api.startGoogleLink(password), (result) => this.flow.set(result ?? null));
    }
  }

  confirm(state: string): void {
    this.run(this.api.confirmGoogleLink(state), () => this.linked(true));
  }

  prove(caseId: number, survivingId: number, input: HTMLInputElement, event: Event): void {
    event.preventDefault();
    const password = input.value;
    input.value = '';
    if (!Number.isSafeInteger(caseId) || caseId < 1 ||
        !Number.isSafeInteger(survivingId) || survivingId < 1 || !password) return;
    this.run(this.api.proveDuplicateCase(caseId, survivingId, password),
      () => this.message.set('account.identityActions.approved'));
  }

  private linked(linked: boolean): void {
    this.google.update((status) => ({ available: status?.available ?? false, linked }));
    this.flow.set(null);
    this.message.set(linked ? 'account.identityActions.linked' : 'account.identityActions.unlinked');
  }

  private run<T>(request: Observable<T>, success: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    request.pipe(finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: success,
      error: () => this.message.set('account.identityActions.failed'),
    });
  }
}
