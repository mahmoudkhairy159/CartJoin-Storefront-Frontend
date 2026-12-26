import { Location } from '@angular/common';
import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { ToastService } from '@core/notifications/toast.service';
import { environment } from '@env/environment';
import { INLINE_REQUEST_ERRORS } from './api-request';
import { errorInterceptor } from './error.interceptor';

describe('Storefront error responses', () => {
  const toast = { show: vi.fn() };
  let http: HttpTestingController;
  let client: HttpClient;
  let router: Router;
  let location: Location;
  const openerDescriptor = Object.getOwnPropertyDescriptor(window, 'opener');
  const previewQuery = new URLSearchParams({
    designPreview: '166b1253-c1a2-4a80-933a-537ca96d82c0',
    previewArea: 'home',
    previewOrigin: environment.designPreviewOrigins[0] ?? 'http://localhost:4200',
  });

  beforeEach(() => {
    toast.show.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: ToastService, useValue: toast },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    http.verify();
    history.replaceState(null, '', '/');
    if (openerDescriptor) Object.defineProperty(window, 'opener', openerDescriptor);
    else Reflect.deleteProperty(window, 'opener');
  });

  it.each([403, 404, 410, 429, 500, 503])('leaves product detail %i feedback to the page', (status) => {
    const url = `${environment.apiBaseUrl}/storefront/products/shirt`;
    const failure = vi.fn();
    client.get(url, { context: new HttpContext().set(INLINE_REQUEST_ERRORS, true) }).subscribe({ error: failure });
    http.expectOne(url).flush(
      { message: 'Private reason', errors: { code: 'upstream_unavailable' } },
      { status, statusText: 'Request failed' },
    );
    expect(failure).toHaveBeenCalledOnce();
    expect(toast.show).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it.each([401, 503])('preserves global routing for product detail %i', (status) => {
    const url = `${environment.apiBaseUrl}/storefront/products/shirt`;
    client.get(url, { context: new HttpContext().set(INLINE_REQUEST_ERRORS, true) }).subscribe({ error: vi.fn() });
    http.expectOne(url).flush({}, { status, statusText: 'Unavailable' });
    expect(router.navigate).toHaveBeenCalledWith(
      [status === 401 ? '/auth/sign-in' : '/maintenance'],
      expect.any(Object),
    );
    expect(toast.show).not.toHaveBeenCalled();
  });

  it('preserves the standard error toast for a catalog list read', () => {
    const url = `${environment.apiBaseUrl}/storefront/products`;
    client.get(url).subscribe({ error: vi.fn() });
    http.expectOne(url).flush({ message: 'List unavailable' }, { status: 500, statusText: 'Failed' });
    expect(toast.show).toHaveBeenCalledWith('List unavailable', { translate: false, tone: 'danger' });
  });

  it.each(['PUT', 'DELETE'])('leaves opted-in %s feedback inline and ordinary mutations unchanged', (method) => {
    const url = `${environment.apiBaseUrl}/storefront/stock-watches/42`;
    const failure = vi.fn();
    client.request(method, url, { context: new HttpContext().set(INLINE_REQUEST_ERRORS, true) }).subscribe({ error: failure });
    http.expectOne(url).flush({ message: 'Private reason' }, { status: 500, statusText: 'Failed' });
    expect(failure).toHaveBeenCalledOnce();
    expect(toast.show).not.toHaveBeenCalled();
    client.request(method, url).subscribe({ error: failure });
    http.expectOne(url).flush({ message: 'Unavailable' }, { status: 500, statusText: 'Failed' });
    expect(toast.show).toHaveBeenCalledWith('Unavailable', { translate: false, tone: 'danger' });
  });

  it('opens the maintenance page when the server refuses a new guest checkout', () => {
    vi.spyOn(location, 'path').mockReturnValue('/account');
    const url = `${environment.apiBaseUrl}/guest/checkout`;
    const failure = vi.fn();
    client.post(url, {}).subscribe({ error: failure });
    http.expectOne(url).flush(
      { message: 'Closed for maintenance', errors: { code: 'storefront_maintenance' } },
      { status: 503, statusText: 'Service Unavailable' },
    );

    expect(router.navigate).toHaveBeenCalledWith(['/maintenance'], {
      state: { maintenanceMessage: 'Closed for maintenance' },
    });
    expect(toast.show).not.toHaveBeenCalled();
    expect(failure).toHaveBeenCalled();
  });

  it.each([
    '/track/GT-17?lang=ar',
    '/auth/sign-in?returnUrl=%2Faccount%2Finvoices%2F17',
    '/account/invoices/17',
    '/checkout/confirm/17',
    '/checkout/payment-return',
  ])('keeps the direct %s page open when its chrome is unavailable', (path) => {
    vi.spyOn(location, 'path').mockReturnValue(path);
    const url = `${environment.apiBaseUrl}/storefront/settings`;
    const failure = vi.fn();
    client.get(url).subscribe({ error: failure });
    http.expectOne(url).flush(
      { message: 'Closed for maintenance', errors: { code: 'storefront_maintenance' } },
      { status: 503, statusText: 'Service Unavailable' },
    );

    expect(router.navigate).not.toHaveBeenCalled();
    expect(toast.show).not.toHaveBeenCalled();
    expect(failure).toHaveBeenCalled();
  });

  it('opens the maintenance page for a direct shopping route', () => {
    vi.spyOn(location, 'path').mockReturnValue('/shop');
    const url = `${environment.apiBaseUrl}/storefront/settings`;
    client.get(url).subscribe({ error: vi.fn() });
    http.expectOne(url).flush(
      { message: 'Closed for maintenance', errors: { code: 'storefront_maintenance' } },
      { status: 503, statusText: 'Service Unavailable' },
    );

    expect(router.navigate).toHaveBeenCalledWith(['/maintenance'], {
      state: { maintenanceMessage: 'Closed for maintenance' },
    });
  });

  it('lets the isolated homepage continue through failed public reads and still redirects refused writes', () => {
    history.replaceState(null, '', `/?${previewQuery}`);
    Object.defineProperty(window, 'opener', { configurable: true, value: { postMessage: vi.fn() } });
    const response = { message: 'Closed for maintenance', errors: { code: 'storefront_maintenance' } };
    const options = { status: 503, statusText: 'Service Unavailable' };
    for (const path of ['/storefront/settings', '/storefront/home']) {
      const url = `${environment.apiBaseUrl}${path}`;
      const error = vi.fn();
      client.get(url).subscribe({ error });
      http.expectOne(url).flush(response, options);
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
    }
    expect(router.navigate).not.toHaveBeenCalled();

    const sale = `${environment.apiBaseUrl}/guest/checkout`;
    client.post(sale, {}).subscribe({ error: vi.fn() });
    http.expectOne(sale).flush(response, options);
    expect(router.navigate).toHaveBeenCalledWith(['/maintenance'], { state: { maintenanceMessage: response.message } });
  });

  it('still opens maintenance when a public visitor copies the preview URL', () => {
    history.replaceState(null, '', `/?${previewQuery}`);
    Object.defineProperty(window, 'opener', { configurable: true, value: null });
    const url = `${environment.apiBaseUrl}/storefront/settings`;
    client.get(url).subscribe({ error: vi.fn() });
    http.expectOne(url).flush(
      { message: 'Closed for maintenance', errors: { code: 'storefront_maintenance' } },
      { status: 503, statusText: 'Service Unavailable' },
    );
    expect(router.navigate).toHaveBeenCalledWith(['/maintenance'], expect.anything());
  });

  it('keeps a service outage on an existing invoice from redirecting the customer', () => {
    const url = `${environment.apiBaseUrl}/invoices/17`;
    client.get(url).subscribe({ error: vi.fn() });
    http.expectOne(url).flush(
      { message: 'Service unavailable' },
      { status: 503, statusText: 'Service Unavailable' },
    );

    expect(router.navigate).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('errors.generic', { translate: true, tone: 'danger' });
  });
});
