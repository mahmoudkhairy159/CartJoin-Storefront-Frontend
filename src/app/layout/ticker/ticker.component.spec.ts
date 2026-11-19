import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer, NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { AnnouncementBar } from '@domain/models/storefront.model';
import { TickerComponent } from './ticker.component';

function renderTicker(announcement: AnnouncementBar) {
  const events = new Subject<NavigationEnd>();
  const serializer = new DefaultUrlSerializer();
  TestBed.configureTestingModule({
    imports: [TickerComponent],
    providers: [
      { provide: I18nService, useValue: { language: () => 'en' } },
      { provide: StorefrontSettingsStore, useValue: { announcement: () => announcement } },
      {
        provide: Router,
        useValue: { url: '/', events, parseUrl: (url: string) => serializer.parse(url) },
      },
    ],
  });
  const fixture = TestBed.createComponent(TickerComponent);
  fixture.detectChanges();
  return {
    text: () => fixture.nativeElement.textContent as string,
    navigate: (url: string) => {
      events.next(new NavigationEnd(1, url, url));
      fixture.detectChanges();
    },
    redraw: () => fixture.detectChanges(),
  };
}

describe('TickerComponent', () => {
  afterEach(() => vi.useRealTimers());

  it('updates page targeting after navigation and hides at expiry without a reload', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-19T12:00:00Z'));
    const ticker = renderTicker({
      enabled: true,
      text: 'Seasonal delivery offer',
      pages: ['home', 'product'],
      expires_at: '2026-11-19T12:01:00Z',
    });

    expect(ticker.text()).toContain('Seasonal delivery offer');
    ticker.navigate('/shop?categoryId=12');
    expect(ticker.text()).not.toContain('Seasonal delivery offer');
    ticker.navigate('/product/linen-bag');
    expect(ticker.text()).toContain('Seasonal delivery offer');

    vi.advanceTimersByTime(60_000);
    ticker.redraw();
    expect(ticker.text()).not.toContain('Seasonal delivery offer');
  });

  it('keeps announcements with no targeting visible across pages', () => {
    const ticker = renderTicker({ enabled: true, text: 'Open today' });
    ticker.navigate('/vendor');
    expect(ticker.text()).toContain('Open today');
  });
});
