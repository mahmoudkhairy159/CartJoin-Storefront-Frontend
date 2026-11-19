import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { ApiClient } from '@core/api/api-client.service';

interface ConsentPreference {
  purpose: 'offers' | 'cart_recovery' | 'purchase_feedback';
  channel: 'email' | 'sms';
  granted: boolean;
}
interface ConsentState {
  tenant_id: number;
  notice_version: string;
  preferences: ConsentPreference[];
}

@Component({
  selector: 'app-marketing-consent',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="consent" aria-labelledby="marketing-consent-heading">
      <div class="eyebrow">{{ 'marketingConsent.storeOnly' | translate }}</div>
      <h3 id="marketing-consent-heading">{{ 'marketingConsent.title' | translate }}</h3>
      <p>{{ 'marketingConsent.description' | translate }}</p>
      @if (loading()) {
        <p role="status">{{ 'marketingConsent.loading' | translate }}</p>
      } @else if (failed()) {
        <div role="alert"><p>{{ 'marketingConsent.loadFailed' | translate }}</p>
          <button type="button" (click)="load()">{{ 'marketingConsent.retry' | translate }}</button>
        </div>
      } @else {
        @for (purpose of purposes; track purpose) {
          <fieldset>
            <legend>{{ ('marketingConsent.' + purpose) | translate }}</legend>
            <p>{{ ('marketingConsent.' + purpose + 'Help') | translate }}</p>
            <div class="choices">
              @for (preference of preferences(purpose); track preference.channel) {
                <label>
                  <input type="checkbox" [checked]="preference.granted" [disabled]="saving()"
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
    :host { display:block; margin-block:2rem; }
    .consent { padding:clamp(1.25rem,3vw,2rem); border:1px solid var(--line,#d5d8ce); border-radius:1rem; }
    .eyebrow { font-size:.72rem; text-transform:uppercase; letter-spacing:.09em; color:var(--ink-2); }
    h3 { margin:.6rem 0; font-size:1.35rem; }
    p { line-height:1.65; color:var(--ink-2); max-width:65ch; margin:.5rem 0 1rem; }
    fieldset { border:0; padding:1rem 0; margin:0; border-top:1px solid var(--line,#d5d8ce); }
    legend { font-weight:650; float:inline-start; width:100%; padding:0; }
    fieldset p { clear:both; font-size:.875rem; }
    .choices { display:flex; flex-wrap:wrap; gap:1rem 2rem; }
    label { display:flex; align-items:center; gap:.6rem; cursor:pointer; padding:.25rem 0; }
    input { inline-size:1.1rem; block-size:1.1rem; accent-color:var(--accent); }
    input:focus-visible,button:focus-visible { outline:2px solid currentColor; outline-offset:4px; }
    .transactional { border-top:1px solid var(--line,#d5d8ce); padding-block-start:1rem; font-size:.8rem; }
    .feedback { min-block-size:1.5rem; margin:0; font-size:.875rem; }
    button { border:1px solid currentColor; padding:.5rem 1rem; background:transparent; border-radius:.5rem; color:inherit; cursor:pointer; }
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
