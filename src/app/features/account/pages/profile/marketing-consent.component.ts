import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { ApiClient } from '@core/api/api-client.service';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';

interface ConsentPreference {
  purpose: 'offers' | 'cart_recovery' | 'purchase_feedback';
  channel: 'email' | 'sms' | 'in_app';
  granted: boolean;
}
interface ConsentState {
  tenant_id: number;
  notice_version: string;
  preferences: ConsentPreference[];
}

@Component({
  selector: 'app-marketing-consent',
  imports: [TranslatePipe, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="consent" aria-labelledby="marketing-consent-heading">
      <p class="eyebrow">{{ 'marketingConsent.storeOnly' | translate }}</p>
      <h2 id="marketing-consent-heading">{{ 'marketingConsent.title' | translate }}</h2>
      <p>{{ 'marketingConsent.description' | translate }}</p>
      @if (loading() && !state()) {
        <app-skeleton kind="form" [count]="3" [columns]="2" [label]="'marketingConsent.loading' | translate" />
      } @else if (failed()) {
        <div role="alert"><p class="err">{{ 'marketingConsent.loadFailed' | translate }}</p>
          <button type="button" class="btn ghost sm" (click)="load()">{{ 'marketingConsent.retry' | translate }}</button>
        </div>
      } @else {
        @for (purpose of purposes; track purpose) {
          <fieldset>
            <legend>{{ ('marketingConsent.' + purpose) | translate }}</legend>
            <p>{{ ('marketingConsent.' + purpose + 'Help') | translate }}</p>
            <div class="choices">
              @for (preference of preferences(purpose); track preference.channel) {
                <label class="choice">
                  <input type="checkbox" role="switch" class="toggle" [checked]="preference.granted"
                    [attr.aria-checked]="preference.granted" [disabled]="saving() || loading()"
                    (change)="change(preference, $event)" />
                  {{ ('marketingConsent.' + preference.channel) | translate }}
                </label>
              }
            </div>
          </fieldset>
        }
      }
      <p class="transactional">{{ 'marketingConsent.transactional' | translate }}</p>
      <p class="feedback" role="status" aria-live="polite">{{ message() | translate }}</p>
    </section>
  `,
  styles: `
    :host { display: block; margin-block-end: var(--cj-space-4); }
    .consent {
      padding: var(--cj-space-6);
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-1);
    }
    .eyebrow { margin: 0; }
    h2 { margin: var(--cj-space-2) 0; font-size: var(--cj-text-lg); font-weight: 600; }
    p { line-height: var(--cj-leading-relaxed); color: var(--text); max-width: 65ch; margin: var(--cj-space-2) 0 var(--cj-space-4); }
    .err { color: var(--danger); }
    fieldset { border: 0; padding: var(--cj-space-4) 0; margin: 0; border-block-start: 1px solid var(--hairline); }
    legend { font-weight: 600; color: var(--ink); float: inline-start; width: 100%; padding: 0; }
    fieldset p { clear: both; font-size: var(--cj-text-md); color: var(--muted); }
    .choices { display: flex; flex-wrap: wrap; gap: var(--cj-space-2) var(--cj-space-8); }
    .choice { display: flex; align-items: center; gap: var(--cj-space-2); cursor: pointer; color: var(--ink); }
    .choice:has(input:disabled) { cursor: progress; color: var(--muted); }
    .transactional { border-block-start: 1px solid var(--hairline); padding-block-start: var(--cj-space-4); font-size: var(--cj-text-sm); color: var(--muted); }
    .feedback { min-block-size: 1.5rem; margin: 0; font-size: var(--cj-text-md); }
  `,
})
export class MarketingConsentComponent {
  private readonly api = inject(ApiClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly purposes = ['offers', 'cart_recovery', 'purchase_feedback'] as const;
  readonly state = signal<ConsentState | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');

  constructor() { this.load(); }

  preferences(purpose: ConsentPreference['purpose']): ConsentPreference[] {
    return this.state()?.preferences.filter((p) => p.purpose === purpose) ?? [];
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.get<ConsentState>('marketing-consents').pipe(
      finalize(() => this.loading.set(false)), takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (data) => { if (data) this.state.set(data); else this.failed.set(true); },
      error: () => this.failed.set(true),
    });
  }

  change(preference: ConsentPreference, event: Event): void {
    const control = event.target as HTMLInputElement;
    const granted = control.checked;
    control.checked = preference.granted;
    const state = this.state();
    if (!state || this.saving()) return;
    this.saving.set(true);
    this.message.set('marketingConsent.saving');
    this.api.put<ConsentState>('marketing-consents', {
      purpose: preference.purpose, channel: preference.channel, granted,
      notice_version: state.notice_version,
    }).pipe(finalize(() => this.saving.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => {
        if (data) { this.state.set(data); this.message.set('marketingConsent.saved'); }
        else this.message.set('marketingConsent.saveFailed');
      },
      error: () => this.message.set('marketingConsent.saveFailed'),
    });
  }
}
