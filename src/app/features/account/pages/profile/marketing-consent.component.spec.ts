import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import { ApiClient } from '@core/api/api-client.service';
import { MarketingConsentComponent } from './marketing-consent.component';

describe('Store-specific purchase feedback permission', () => {
  function setup() {
    const state = {
      tenant_id: 7, notice_version: 'current-notice', preferences: [
        { purpose: 'offers' as const, channel: 'sms' as const, granted: true },
        { purpose: 'cart_recovery' as const, channel: 'sms' as const, granted: false },
        { purpose: 'purchase_feedback' as const, channel: 'sms' as const, granted: false },
        { purpose: 'purchase_feedback' as const, channel: 'email' as const, granted: false },
      ],
    };
    const response = new Subject<typeof state>();
    const api = { get: vi.fn(() => of(state)), put: vi.fn(() => response) };
    TestBed.configureTestingModule({ providers: [provideTranslateService({ lang: 'en' }),
      { provide: ApiClient, useValue: api }] });
    const fixture = TestBed.createComponent(MarketingConsentComponent);
    fixture.detectChanges();
    return { fixture, state, api, response };
  }

  it('renders feedback separately without granting it from an existing offers choice', () => {
    const { fixture, api } = setup();
    const fields = fixture.nativeElement.querySelectorAll('fieldset');
    expect(fields).toHaveLength(3);
    expect(fields[2].querySelector('input').checked).toBe(false);
    expect(fields[0].querySelector('input').checked).toBe(true);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('sends only the chosen purpose and notice, then accepts the authoritative result', () => {
    const { fixture, state, api, response } = setup();
    const control = fixture.nativeElement.querySelectorAll('input')[2] as HTMLInputElement;
    control.click(); fixture.detectChanges();
    expect(api.put).toHaveBeenCalledWith('marketing-consents', {
      purpose: 'purchase_feedback', channel: 'sms', granted: true, notice_version: 'current-notice',
    });
    expect(control.checked).toBe(false);
    expect(control.disabled).toBe(true);
    response.next({ ...state, preferences: state.preferences.map(row =>
      row.purpose === 'purchase_feedback' && row.channel === 'sms' ? { ...row, granted: true } : row) });
    response.complete(); fixture.detectChanges();
    expect(control.checked).toBe(true);
    expect(control.disabled).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('input')[0].checked).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('input')[3].checked).toBe(false);
  });

  it('preserves the saved choice and reports failure when permission saving is rejected', () => {
    const { fixture, response } = setup();
    const control = fixture.nativeElement.querySelectorAll('input')[2] as HTMLInputElement;
    control.click(); fixture.detectChanges();
    response.error(new Error('stale notice')); fixture.detectChanges();
    expect(control.checked).toBe(false);
    expect(control.disabled).toBe(false);
    expect(fixture.componentInstance.message()).toBe('marketingConsent.saveFailed');
  });
});
