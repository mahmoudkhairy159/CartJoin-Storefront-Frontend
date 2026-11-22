import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ReferenceApi } from '@core/api/reference.api';
import { StorefrontApi } from '@core/api/storefront.api';
import { I18nService } from '@core/i18n/i18n.service';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { ThemeService } from '@core/preferences/theme.service';
import { StorefrontSettingsStore } from './storefront-settings.store';

describe('StorefrontSettingsStore', () => {
  const api = { settings: vi.fn(), publishedDesign: vi.fn(), navigationMenus: vi.fn() };

  beforeEach(() => {
    vi.useFakeTimers();
    api.settings.mockReset().mockReturnValue(of({ guest_checkout_enabled: true }));
    api.publishedDesign.mockReset().mockReturnValue(of(undefined));
    api.navigationMenus.mockReset().mockReturnValue(of({}));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    TestBed.configureTestingModule({
      providers: [
        { provide: StorefrontApi, useValue: api },
        { provide: ReferenceApi, useValue: { read: (_domain: string, _params: unknown, read: () => unknown) => read() } },
        { provide: I18nService, useValue: { language: signal('en'), useTenantDefault: vi.fn() } },
        { provide: ThemeService, useValue: { applyDefault: vi.fn(), applyColors: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('refreshes mounted settings after one minute and retains known settings on errors', () => {
    const store = TestBed.inject(StorefrontSettingsStore);
    expect(store.settings()?.guest_checkout_enabled).toBe(true);

    api.settings.mockReturnValueOnce(throwError(() => new Error('temporary failure')));
    vi.advanceTimersByTime(60_000);
    expect(store.settings()?.guest_checkout_enabled).toBe(true);
    expect(api.settings.mock.calls[1]?.[0].get(SILENT_BACKGROUND_REQUEST)).toBe(true);

    api.settings.mockReturnValueOnce(of({ guest_checkout_enabled: false }));
    vi.advanceTimersByTime(15_000);
    expect(store.settings()?.guest_checkout_enabled).toBe(false);
  });

  it('refreshes once when a suspended tab becomes visible again', () => {
    const store = TestBed.inject(StorefrontSettingsStore);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.advanceTimersByTime(60_000);
    expect(api.settings).toHaveBeenCalledTimes(1);

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    api.settings.mockReturnValueOnce(of({ guest_checkout_enabled: false }));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    expect(api.settings).toHaveBeenCalledTimes(2);
    expect(store.settings()?.guest_checkout_enabled).toBe(false);
  });

  it('reapplies the default storefront language when the tenant clears its override', () => {
    api.settings.mockReturnValueOnce(of({ default_locale: 'ar' }));
    TestBed.inject(StorefrontSettingsStore);
    const i18n = TestBed.inject(I18nService);
    expect(i18n.useTenantDefault).toHaveBeenLastCalledWith('ar');

    api.settings.mockReturnValueOnce(of({ default_locale: null }));
    vi.advanceTimersByTime(60_000);
    expect(i18n.useTenantDefault).toHaveBeenLastCalledWith('en');
  });

  it('can establish the preview tenant from the published design while the storefront is in maintenance', () => {
    api.settings.mockReturnValueOnce(throwError(() => ({ status: 503 })));
    api.publishedDesign.mockReturnValueOnce(of({ preview_tenant_key: 'preview-tenant', design: { site_name: 'Shop' } }));
    const store = TestBed.inject(StorefrontSettingsStore);
    expect(store.settingsLoaded()).toBe(true);
    expect(store.previewTenantKey()).toBe('preview-tenant');
  });

  it('uses the base announcement in a private preview when draft translation is cleared', () => {
    api.settings.mockReturnValueOnce(of({
      announcement_bar: { enabled: true, text: 'Published translation', fallback_text: 'Base message' },
    }));
    const store = TestBed.inject(StorefrontSettingsStore);
    expect(store.announcement()?.text).toBe('Published translation');
    store.previewDesign({ announcement_text: { en: 'Draft translation' } });
    expect(store.announcement()?.text).toBe('Draft translation');
    store.previewDesign({});
    expect(store.announcement()?.text).toBe('Base message');
    expect(store.settings()?.announcement_bar?.text).toBe('Published translation');
  });
});
