import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { ApiClient } from '@core/api/api-client.service';
import { ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { Paginated } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ThemeService } from '@core/preferences/theme.service';
import { Currency } from '@domain/models/customer.model';
import { ProfileComponent } from './profile.component';

describe('Profile display currency', () => {
  function page(current_page: number, id: number, code: string): Paginated<Currency> {
    return {
      items: [{ id, code, name: code, symbol: code }],
      pagination: { current_page, last_page: 2, per_page: 1, total: 2, from: current_page, to: current_page },
    };
  }

  function open(initial: number | null = null) {
    const current = signal(initial);
    const patch = vi.fn(({ currencyId }: { currencyId: number | null }) => current.set(currencyId));
    const second = new Subject<Paginated<Currency>>();
    const currencyPage = vi.fn((index: number) => index === 1 ? of(page(1, 27, 'GBP')) : second);
    const updatePreferences = vi.fn(() => of(undefined));
    const customer = signal({ id: 5, name: 'Example' });
    const updateProfile = vi.fn(() => of(customer()));
    const fixture = TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AccountApi, useValue: { updatePreferences, updateProfile, addresses: () => of([]) } },
        { provide: ApiClient, useValue: {} },
        { provide: ReferenceApi, useValue: { currencyPage } },
        { provide: PreferencesStore, useValue: { currencyId: current, patch } },
        { provide: SessionStore, useValue: { customer, setCustomer: customer.set } },
        { provide: AuthService, useValue: {} },
        { provide: ThemeService, useValue: { theme: () => 'noir', toggle: vi.fn() } },
        { provide: I18nService, useValue: { language: () => 'en' } },
        { provide: ToastService, useValue: { show: vi.fn() } },
      ],
    }).overrideComponent(ProfileComponent, { set: { imports: [], template: '' } }).createComponent(ProfileComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const control = component.details.controls.currency_id;
    function finish() {
      second.next(page(2, 87, 'JPY'));
      second.complete();
      fixture.detectChanges();
    }
    return { fixture, component, control, current, patch, currencyPage, updateProfile, updatePreferences, second, finish };
  }

  it('loads all active pages before resolving a stored choice outside the first page', () => {
    const { currencyPage, control, finish } = open(87);
    expect(currencyPage.mock.calls.map(([index]) => index)).toEqual([1, 2]);
    expect(control.disabled).toBe(true);
    finish();
    expect(control.enabled).toBe(true);
    expect(control.value).toBe(87);
  });

  it('saves the display choice locally and sends only dark mode to update-preferences', () => {
    const { component, control, updatePreferences, finish, patch } = open();
    finish();
    control.setValue(87);
    control.markAsDirty();
    component.saveDetails();
    expect(patch).toHaveBeenCalledWith({ currencyId: 87 });
    expect(updatePreferences).not.toHaveBeenCalled();
    component.toggleDarkMode();
    expect(updatePreferences).toHaveBeenCalledWith({ dark_mode: true });
  });

  it('preserves the saved preference during an incomplete read and allows name changes', () => {
    const { component, control, second, updateProfile, patch } = open(87);
    second.error({ status: 500 });
    expect(control.disabled).toBe(true);
    component.details.controls.name.setValue('New name');
    component.saveDetails();
    expect(updateProfile).toHaveBeenCalledWith({ name: 'New name' });
    expect(patch).not.toHaveBeenCalled();
  });

  it('follows footer changes when pristine and retains a pending selection while editing', () => {
    const { current, control, finish, fixture } = open(99);
    finish();
    expect(control.value).toBeNull();
    current.set(27);
    fixture.detectChanges();
    expect(control.value).toBe(27);
    control.setValue(null);
    control.markAsDirty();
    current.set(87);
    fixture.detectChanges();
    expect(control.value).toBeNull();
  });

  it('retries failed loads once without presenting partial choices', () => {
    const { component, currencyPage, second, control, fixture, current } = open(87);
    second.error({ status: 500 });
    expect(component.currencyStatus()).toBe('failed');
    expect(component.currencies()).toEqual([]);
    expect(control.disabled).toBe(true);
    const nextPage = new Subject<Paginated<Currency>>();
    currencyPage.mockImplementation((index) => index === 1 ? of(page(1, 27, 'GBP')) : nextPage);
    component.retryCurrencies();
    component.retryCurrencies();
    expect(currencyPage.mock.calls.map(([index]) => index)).toEqual([1, 2, 1, 2]);
    nextPage.next(page(2, 87, 'JPY'));
    nextPage.complete();
    fixture.detectChanges();
    expect(control.value).toBe(87);
    expect(current()).toBe(87);
  });
});
