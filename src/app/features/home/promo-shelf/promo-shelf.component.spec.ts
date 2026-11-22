import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { I18nService } from '@core/i18n/i18n.service';
import { MeasuredBannerDirective } from '@core/measurement/measured-banner.directive';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { Banner } from '@domain/models/storefront.model';
import promoEn from '../../../../../public/i18n/fragments/promo-shelf.en.json';
import promoAr from '../../../../../public/i18n/fragments/promo-shelf.ar.json';
import { PromoShelfComponent, promoShelfLayout } from './promo-shelf.component';
import { promoTiming, promoWhen } from './promo-timing';

const NOW = Date.parse('2026-11-21T10:00:00Z');
const HOUR = 3_600_000;

function banner(id: number, extra: Partial<Banner> = {}): Banner {
  return { id, placement: 'homepage_promo', title: `Campaign ${id}`, link_url: '/shop', ...extra };
}

describe('Promo shelf', () => {
  const language = signal<'en' | 'ar'>('en');

  function mount(banners: Banner[], lang: 'en' | 'ar' = 'en') {
    language.set(lang);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ lang }),
        { provide: I18nService, useValue: { language } },
        { provide: ShoppingMeasurementStore, useValue: { headers: () => ({}), trackBanner: vi.fn() } },
        { provide: StorefrontDesignPreviewService, useValue: { state: () => null } },
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { ...promoEn, common: { viewPromotion: 'View promotion' } });
    translate.setTranslation('ar', { ...promoAr, common: { viewPromotion: 'عرض العرض' } });
    translate.use(lang);
    const fixture = TestBed.createComponent(PromoShelfComponent);
    fixture.componentRef.setInput('banners', banners);
    fixture.componentRef.setInput('serverTime', new Date(NOW).toISOString());
    fixture.detectChanges();
    return fixture;
  }

  function render(banners: Banner[], lang: 'en' | 'ar' = 'en'): HTMLElement {
    return mount(banners, lang).nativeElement;
  }

  function timingText(extra: Partial<Banner>, lang: 'en' | 'ar' = 'en'): string | null {
    const el = render([banner(1, extra)], lang);
    return el.querySelector('.timing')?.textContent?.trim() ?? null;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('picks the layout from the count', () => {
    expect([1, 2, 3, 4, 7].map(promoShelfLayout)).toEqual(['single', 'pair', 'trio', 'rail', 'rail']);
    const cases: [number, string, string][] = [
      [1, 'single', 'band'],
      [2, 'pair', 'tile'],
      [3, 'trio', 'lead'],
      [5, 'rail', 'lead'],
    ];
    for (const [count, layout, leadKind] of cases) {
      TestBed.resetTestingModule();
      const el = render(Array.from({ length: count }, (_, i) => banner(i + 1)));
      const shelf = el.querySelector('.shelf');
      expect(shelf?.getAttribute('data-layout')).toBe(layout);
      expect(shelf?.getAttribute('data-banner-placement')).toBe('homepage_promo');
      expect(el.querySelectorAll('app-promo-tile').length).toBe(count);
      expect(el.querySelector('app-promo-tile')?.getAttribute('data-kind')).toBe(leadKind);
      const rest = el.querySelector('.rest');
      expect(rest?.getAttribute('role') ?? null).toBe(layout === 'rail' ? 'region' : null);
    }
  });

  it('mixes a hero and a promotion into one pair, each measured in its own slot', () => {
    const banners = [banner(1, { placement: 'homepage_hero' }), banner(2)];
    const fixture = mount(banners);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.shelf')?.getAttribute('data-layout')).toBe('pair');
    const measured = fixture.debugElement.queryAll(By.directive(MeasuredBannerDirective));
    expect(measured.map((d) => d.injector.get(MeasuredBannerDirective).banner().placement)).toEqual([
      'homepage_hero',
      'homepage_promo',
    ]);
    // Section titles stay h2 unless the shelf leads the page.
    expect(el.querySelector('h1')).toBeNull();
    fixture.componentRef.setInput('pageHeading', true);
    fixture.detectChanges();
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Campaign 1');
    expect(el.querySelectorAll('h2.title').length).toBe(1);
  });

  it('keeps impression and click measurement on every promotion', () => {
    const fixture = mount([banner(1), banner(2), banner(3), banner(4)]);
    const measured = fixture.debugElement.queryAll(By.directive(MeasuredBannerDirective));
    expect(measured.map((d) => d.injector.get(MeasuredBannerDirective).banner().id)).toEqual([1, 2, 3, 4]);
    // The directive's host contains the tile link, so its click check can find it.
    for (const d of measured) {
      expect((d.nativeElement as HTMLElement).querySelector('a[href]')).not.toBeNull();
    }
  });

  it('links the whole tile through the safe banner URL and opens new tabs safely', () => {
    const el = render([
      banner(1, { link_url: 'https://partner.example.com/sale', link_target: '_blank' }),
      banner(2, { link_url: 'javascript:alert(1)' }),
      banner(3, { link_url: null, url: '/shop?categoryId=5' }),
    ]);
    const tiles = el.querySelectorAll('app-promo-tile');
    const first = tiles[0]?.querySelector('a.tile') as HTMLAnchorElement;
    expect(first.getAttribute('href')).toBe('https://partner.example.com/sale');
    expect(first.target).toBe('_blank');
    expect(first.rel).toBe('noopener noreferrer');
    expect(tiles[0]?.querySelectorAll('a').length).toBe(1);

    expect(tiles[1]?.querySelector('a')).toBeNull();
    expect(tiles[1]?.querySelector('.cta')).toBeNull();

    const third = tiles[2]?.querySelector('a.tile') as HTMLAnchorElement;
    expect(third.getAttribute('href')).toBe('/shop?categoryId=5');
    expect(third.hasAttribute('target')).toBe(false);
    expect(third.hasAttribute('rel')).toBe(false);
    expect(third.querySelector('.cta')?.textContent).toContain('View promotion');
  });

  it('names each tile link by its title and schedule', () => {
    const el = render([banner(9, { ends_at: new Date(NOW + 30 * HOUR).toISOString() })]);
    const link = el.querySelector('a.tile') as HTMLAnchorElement;
    const ids = link.getAttribute('aria-labelledby')?.split(' ') ?? [];
    const name = ids.map((id) => el.querySelector(`#${id}`)?.textContent?.trim()).join(' ');
    expect(name).toBe('Campaign 9 Ends in 1 day');
  });

  it('counts down inside 72 hours', () => {
    expect(timingText({ ends_at: new Date(NOW + 5 * HOUR).toISOString() })).toBe('Ends in 5 hours');
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: new Date(NOW + 50 * HOUR).toISOString() })).toBe('Ends in 2 days');
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: new Date(NOW + 50 * HOUR).toISOString() }, 'ar')).toBe('ينتهي خلال يومين');
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: new Date(NOW + 5 * HOUR).toISOString() }, 'ar')).toBe('ينتهي خلال 5 ساعات');
  });

  it('names the end date when it is further out', () => {
    expect(timingText({ ends_at: '2026-11-30T21:59:00Z' })).toBe('Ends 30 Nov');
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: '2027-01-15T12:00:00Z' })).toBe('Ends 15 Jan 2027');
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: new Date(2026, 11, 22, 12).toISOString() }, 'ar')).toBe('ينتهي 22 ديسمبر');
  });

  it('names a future start date', () => {
    expect(timingText({ starts_at: '2026-12-01T09:00:00Z', ends_at: '2026-12-31T09:00:00Z' })).toBe(
      'Starts 1 Dec',
    );
  });

  it('shows no schedule line without dates or once the campaign has ended', () => {
    expect(timingText({})).toBeNull();
    TestBed.resetTestingModule();
    expect(timingText({ ends_at: new Date(NOW - HOUR).toISOString() })).toBeNull();
    TestBed.resetTestingModule();
    expect(timingText({ starts_at: new Date(NOW - HOUR).toISOString() })).toBeNull();
  });

  it('runs the schedule on the server clock', () => {
    // Local clock is 3 days behind the server: a campaign ending in 4 server-hours counts hours.
    const ends = NOW + 4 * HOUR;
    const timing = promoTiming({ ends_at: new Date(ends).toISOString() }, NOW);
    expect(timing?.relative).toEqual({ value: 4, unit: 'hour' });
    expect(promoWhen(timing!, 'en', NOW)).toBe('in 4 hours');
    vi.setSystemTime(NOW - 72 * HOUR);
    const el = render([banner(1, { ends_at: new Date(ends).toISOString() })]);
    expect(el.querySelector('.timing')?.textContent?.trim()).toBe('Ends in 4 hours');
  });
});
