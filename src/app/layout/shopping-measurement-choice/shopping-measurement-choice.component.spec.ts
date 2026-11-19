import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { I18nService } from '@core/i18n/i18n.service';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ShoppingMeasurementChoiceComponent } from './shopping-measurement-choice.component';
describe('Honest optional measurement choices', () => {
  it('keeps failed-stop confirmation visible in EN/AR, disables re-enrolment and offers retry', () => {
    const language = signal<'en' | 'ar'>('en');
    const measurement = {
      load: vi.fn(),
      open: signal(true),
      policy: signal({ enabled: true, notice: { en: 'Store notice', ar: 'إشعار المتجر' } }),
      choice: signal('off'),
      busy: signal(false),
      stopPending: signal(true),
      retryingStop: signal(false),
      stopStorageUnavailable: signal(false),
      unavailable: signal(false),
      allow: vi.fn(),
      withdraw: vi.fn(),
      retryStops: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ lang: 'en' }),
        { provide: I18nService, useValue: { language: language.asReadonly() } },
        { provide: ShoppingMeasurementStore, useValue: measurement },
      ],
    });
    const fixture = TestBed.createComponent(ShoppingMeasurementChoiceComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('shoppingMeasurement.stopPending');
    expect(fixture.nativeElement.textContent).toContain('Store notice');
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    expect(
      buttons.find((b) => b.textContent?.includes('shoppingMeasurement.allow'))?.disabled,
    ).toBe(true);
    buttons.find((b) => b.textContent?.includes('shoppingMeasurement.retryStop'))?.click();
    expect(measurement.retryStops).toHaveBeenCalledTimes(1);
    language.set('ar');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('إشعار المتجر');
    expect(fixture.nativeElement.textContent).toContain('shoppingMeasurement.stopPending');
    expect(measurement.allow).not.toHaveBeenCalled();
  });
});
