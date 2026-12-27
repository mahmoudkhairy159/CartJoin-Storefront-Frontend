import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateLoader, TranslateService, provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of } from 'rxjs';

import { httpActivityInterceptor } from '@core/interceptors/http-activity';
import { ToastService } from '@core/notifications/toast.service';
import { environment } from '@env/environment';
import { I18nService, LANGUAGE_SWITCH_CAP_MS } from './i18n.service';

/** A loader whose Arabic catalogue arrives only when the test says so. */
class GatedLoader implements TranslateLoader {
  readonly requests: string[] = [];
  readonly arabic = new Subject<Record<string, string>>();
  getTranslation(lang: string): Observable<Record<string, string>> {
    this.requests.push(lang);
    return lang === 'ar' ? this.arabic : of({ hello: 'Hello' });
  }
}

describe('I18nService language switch', () => {
  let loader: GatedLoader;
  let toast: { show: ReturnType<typeof vi.fn> };
  const api = environment.apiBaseUrl.replace(/\/$/, '') + '/storefront/home';

  function setup(path = '/'): I18nService {
    localStorage.clear();
    history.replaceState(null, '', path);
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    loader = new GatedLoader();
    toast = { show: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({
          loader: { provide: TranslateLoader, useValue: loader },
        }),
        provideHttpClient(withInterceptors([httpActivityInterceptor])),
        provideHttpClientTesting(),
        { provide: ToastService, useValue: toast },
      ],
    });
    return TestBed.inject(I18nService);
  }

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute('data-lang-switching');
    history.replaceState(null, '', '/');
  });

  it('loads only the requested catalogue, including direct Arabic links', () => {
    const i18n = setup('/shop?lang=ar');
    loader.arabic.next({ hello: 'مرحبا' });
    loader.arabic.complete();
    TestBed.tick();
    expect(loader.requests).toEqual(['ar']);
    expect(i18n.language()).toBe('ar');
    expect(TestBed.inject(TranslateService).instant('hello')).toBe('مرحبا');
  });

  it('uses English when the first Arabic download fails without changing the saved choice', () => {
    const i18n = setup('/shop?lang=ar');
    const saved = localStorage.getItem('noor.storefront.prefs');
    loader.arabic.error(new Error('offline'));
    expect(loader.requests).toEqual(['ar', 'en']);
    expect(i18n.language()).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(TestBed.inject(TranslateService).instant('hello')).toBe('Hello');
    expect(new URL(location.href).searchParams.get('lang')).toBe('ar');
    expect(localStorage.getItem('noor.storefront.prefs')).toBe(saved);
  });

  it('uses the private preview language without changing shopper preferences', () => {
    const i18n = setup('/?designPreview=166b1253-c1a2-4a80-933a-537ca96d82c0&previewLocale=ar');
    loader.arabic.next({ hello: 'مرحبا' });
    loader.arabic.complete();
    i18n.useTenantDefault('en');

    expect(i18n.language()).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(localStorage.getItem('noor.storefront.prefs')).toBeNull();
    expect(new URL(location.href).searchParams.get('lang')).toBeNull();
  });

  it('keeps lang and dir until the new catalogue resolves, then flips them together', async () => {
    vi.useFakeTimers();
    const i18n = setup();
    const done = i18n.use('ar');

    expect(i18n.switching()).toBe(true);
    expect(document.documentElement.hasAttribute('data-lang-switching')).toBe(true);
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.language()).toBe('en');
    expect(localStorage.getItem('noor.storefront.prefs') ?? '').not.toContain('"ar"');

    loader.arabic.next({ hello: 'مرحبا' });
    loader.arabic.complete();

    expect(i18n.language()).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(localStorage.getItem('noor.storefront.prefs')).toContain('"language":"ar"');
    expect(new URL(location.href).searchParams.get('lang')).toBe('ar');
    expect(TestBed.inject(TranslateService).getCurrentLang()).toBe('ar');

    await vi.runAllTimersAsync();
    await done;
    expect(i18n.switching()).toBe(false);
    expect(document.documentElement.hasAttribute('data-lang-switching')).toBe(false);
  });

  it('stays on the old language and shows the error toast when the catalogue fails', async () => {
    const i18n = setup();
    const done = i18n.use('ar');

    loader.arabic.error(new Error('offline'));
    await done;

    expect(i18n.language()).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.switching()).toBe(false);
    expect(toast.show).toHaveBeenCalledWith('errors.generic', { translate: true, tone: 'danger' });
    expect(new URL(location.href).searchParams.get('lang')).toBeNull();
  });

  it('stays switching until requests started after the flip settle', async () => {
    vi.useFakeTimers();
    const i18n = setup();
    const http = TestBed.inject(HttpTestingController);
    const client = TestBed.inject(HttpClient);

    const done = i18n.use('ar');
    loader.arabic.next({ hello: 'مرحبا' });
    loader.arabic.complete();
    // The refetch the flip triggers (page effects reading the new language).
    client.get(api).subscribe();

    await vi.advanceTimersByTimeAsync(500);
    expect(i18n.switching()).toBe(true);

    http.expectOne(api).flush({ data: {} });
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(i18n.switching()).toBe(false);
  });

  it('gives up waiting at the cap when a request never settles', async () => {
    vi.useFakeTimers();
    const i18n = setup();
    const client = TestBed.inject(HttpClient);

    const done = i18n.use('ar');
    loader.arabic.next({ hello: 'مرحبا' });
    loader.arabic.complete();
    client.get(api).subscribe();

    await vi.advanceTimersByTimeAsync(LANGUAGE_SWITCH_CAP_MS - 10);
    expect(i18n.switching()).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    await done;
    expect(i18n.switching()).toBe(false);
    expect(i18n.language()).toBe('ar');
  });
});
