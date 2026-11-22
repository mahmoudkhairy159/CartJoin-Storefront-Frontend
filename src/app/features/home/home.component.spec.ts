import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { ReferenceApi } from '@core/api/reference.api';
import { StorefrontApi } from '@core/api/storefront.api';
import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ThemeService } from '@core/preferences/theme.service';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { StorefrontHome, StorefrontSettings } from '@domain/models/storefront.model';
import { HomeComponent } from './home.component';

describe('HomeComponent published layout refresh', () => {
  const featured = { type: 'featured_products' as const, label: 'Featured', products: [] };
  const seasonal = { type: 'featured_category' as const, category_id: 7, label: 'Seasonal', products: [] };
  const visibility = { newest: false, featured: false, makers: false, promotions: false, departments: false, brand_wall: false } as const;
  const settingsFor = (sections: readonly unknown[]): StorefrontSettings => ({ design: { sections: visibility, home_config: { sections } } });
  const original: StorefrontHome = { uses_custom_layout: true, sections: [featured, seasonal], settings: settingsFor([featured, seasonal]) };
  const updated: StorefrontHome = { uses_custom_layout: true, sections: [seasonal, featured], settings: settingsFor([seasonal, featured]) };

  function mount(home: ReturnType<typeof vi.fn>, settings: ReturnType<typeof vi.fn>) {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const preview = { state: signal<'applied' | null>(null) };
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        { provide: StorefrontApi, useValue: { home, settings, navigationMenus: () => of({}) } },
        { provide: ReferenceApi, useValue: { read: (_domain: string, _params: unknown, read: () => unknown) => read() } },
        { provide: CatalogApi, useValue: {} },
        { provide: PreferencesStore, useValue: { language: signal('en'), currencyId: signal(0) } },
        { provide: I18nService, useValue: { language: signal('en'), useTenantDefault: vi.fn() } },
        { provide: SessionStore, useValue: { isAuthenticated: signal(false) } },
        { provide: ThemeService, useValue: { applyDefault: vi.fn(), applyColors: vi.fn() } },
        { provide: StorefrontDesignPreviewService, useValue: preview },
      ],
    }).overrideComponent(HomeComponent, { set: { template: '' } });

    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    return { fixture, preview };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('refreshes composition once when the foreground settings poll sees a changed layout', () => {
    const home = vi.fn().mockReturnValueOnce(of(original)).mockReturnValue(of(updated));
    const settings = vi.fn()
      .mockReturnValueOnce(of(original.settings))
      .mockReturnValueOnce(of(structuredClone(original.settings)))
      .mockReturnValueOnce(of(updated.settings))
      .mockReturnValueOnce(of(structuredClone(updated.settings)))
      .mockReturnValue(of(settingsFor([])));
    const { fixture, preview } = mount(home, settings);
    expect(home).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.homeSections()).toEqual([featured, seasonal]);

    function pollSettings() {
      vi.advanceTimersByTime(60_000);
      fixture.detectChanges();
    }

    pollSettings();
    expect(home).toHaveBeenCalledTimes(1);
    pollSettings();
    expect(home).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.homeSections()).toEqual([seasonal, featured]);
    pollSettings();
    expect(home).toHaveBeenCalledTimes(2);

    preview.state.set('applied');
    TestBed.inject(StorefrontSettingsStore).previewHome({ uses_custom_layout: false, sections: [] });
    pollSettings();
    expect(home).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.homeSections()).toEqual([]);
  });

  it('revalidates if the first published settings arrive with a different layout from the loaded homepage', () => {
    const pendingSettings = new Subject<StorefrontSettings>();
    const home = vi.fn().mockReturnValueOnce(of(original)).mockReturnValue(of(updated));
    const settings = vi.fn().mockReturnValueOnce(pendingSettings).mockReturnValue(of(updated.settings));
    const { fixture } = mount(home, settings);
    expect(home).toHaveBeenCalledTimes(1);

    pendingSettings.next(settingsFor([seasonal, featured]));
    pendingSettings.complete();
    fixture.detectChanges();
    expect(home).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.homeSections()).toEqual([seasonal, featured]);
  });
});
