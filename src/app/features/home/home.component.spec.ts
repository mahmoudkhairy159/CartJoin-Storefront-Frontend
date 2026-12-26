import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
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

  function mount(home: ReturnType<typeof vi.fn>, settings: ReturnType<typeof vi.fn>, catalog = {}) {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const preview = { state: signal<'applied' | null>(null) };
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: StorefrontApi, useValue: { home, settings, navigationMenus: () => of({}) } },
        { provide: ReferenceApi, useValue: { read: (_domain: string, _params: unknown, read: () => unknown) => read() } },
        { provide: CatalogApi, useValue: catalog },
        { provide: PreferencesStore, useValue: { language: signal('en'), currencyId: signal(0) } },
        { provide: I18nService, useValue: { language: signal('en'), useTenantDefault: vi.fn() } },
        { provide: SessionStore, useValue: { isAuthenticated: signal(false) } },
        { provide: ThemeService, useValue: { applyDefault: vi.fn(), applyColors: vi.fn() } },
        { provide: StorefrontDesignPreviewService, useValue: preview },
      ],
    });

    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    return { fixture, preview };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps a department linked while a failed photo falls back to its icon and then text', () => {
    const settings = { design: { sections: { ...visibility, departments: true } } };
    const categories = new Subject<{ items: unknown[] }>();
    const { fixture } = mount(vi.fn(() => of({ settings })), vi.fn(() => of(settings)), {
      categoriesTree: () => categories,
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.catlist')?.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelectorAll('.department-loading')).toHaveLength(4);

    categories.next({ items: [
      { id: 1, name: '  ' },
      { id: 2, name: 'كتب', image_url: '/photo.jpg', icon_url: '/book.svg', products_count: 0 },
    ] });
    fixture.detectChanges();
    expect(el.querySelector('.catlist')?.getAttribute('aria-busy')).toBe('false');
    expect(el.querySelectorAll('.department-tile')).toHaveLength(1);
    expect(el.querySelector('.department-count')?.classList.contains('sr-only')).toBe(true);
    el.querySelector('.department-photo')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.querySelector('.department-icon')?.getAttribute('src')).toBe('/book.svg');
    expect(el.querySelector('.department-count')?.classList.contains('sr-only')).toBe(false);
    el.querySelector('.department-icon')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.querySelector('.department-visual')).toBeNull();
    expect(el.querySelector('.department-tile')?.getAttribute('href')).toBe('/shop?categoryId=2');
    expect(el.querySelector('.department-name')?.textContent).toContain('كتب');
    expect(el.querySelector('.department-count')?.textContent).toContain('0');
  });

  it('keeps vendor routes, product-derived fallback and count-based card layouts', () => {
    const settings = { design: { sections: { ...visibility, makers: true } } };
    const vendor = { id: 1, name: 'North Mill', slug: 'north', logo_url: '/logo.png' };
    const vendors = new Subject<{ items: unknown[] }>();
    const { fixture } = mount(vi.fn(() => of({ settings })), vi.fn(() => of(settings)), {
      products: () => of({ items: [{ id: 9, vendor }], pagination: {} }),
      vendors: () => vendors,
    });
    const el: HTMLElement = fixture.nativeElement;
    const layout = () => el.querySelector('.vendors')?.getAttribute('data-layout');
    expect(layout()).toBe('single');
    expect(el.querySelector('.vendor')?.getAttribute('href')).toBe('/vendor/north');
    el.querySelector('.av img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.querySelector('.av.mono')?.textContent?.trim()).toBe('NM');

    const rows = [vendor, { id: 2, name: 'دار النشر' }, { id: 3, name: 'Studio' }];
    vendors.next({ items: rows });
    fixture.detectChanges();
    expect(layout()).toBe('few');
    expect(el.querySelectorAll('.vendor')[1]?.getAttribute('href')).toBe('/shop?vendorId=2');
    expect(el.querySelectorAll('.av')[1]?.textContent?.trim()).toBe('دا');
    vendors.next({ items: [...rows, { id: 4, name: 'South' }] });
    fixture.detectChanges();
    expect(layout()).toBe('many');
    expect(el.querySelector('[data-home-section="newest"]')).toBeNull();
  });

  it('syncs keyboard and pointer brand selection, missing artwork and refreshed results', () => {
    const settings = { design: { sections: { ...visibility, brand_wall: true } } };
    const brands = new Subject<{ items: unknown[] }>();
    const { fixture } = mount(vi.fn(() => of({ settings })), vi.fn(() => of(settings)), {
      brands: () => brands,
    });
    const el: HTMLElement = fixture.nativeElement;
    const current = () => el.querySelector('.brand.on')?.getAttribute('href');
    expect(el.querySelector('[data-home-section="brand_wall"]')).toBeNull();
    const first = { id: 5, name: 'River' };
    brands.next({ items: [first, { id: 8, name: 'Oasis Light', image_url: '/brand.svg' }] });
    fixture.detectChanges();
    expect(current()).toBe('/shop?brandId=5');
    const links = el.querySelectorAll('.brand');
    links[1]?.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(current()).toBe('/shop?brandId=8');
    el.querySelector('.brand-stage-item.on img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.querySelector('.brand-stage-item.on.mono')?.textContent?.trim()).toBe('OL');
    expect(el.querySelector('.brand.on .brand-logo.mono')?.textContent?.trim()).toBe('OL');
    links[0]?.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    expect(current()).toBe('/shop?brandId=5');
    brands.next({ items: [{ id: 9, name: 'City' }] });
    fixture.detectChanges();
    expect(current()).toBe('/shop?brandId=9');
    brands.next({ items: [] });
    fixture.detectChanges();
    expect(el.querySelector('[data-home-section="brand_wall"]')).toBeNull();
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
