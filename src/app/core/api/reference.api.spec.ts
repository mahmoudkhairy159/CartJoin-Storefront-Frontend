import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { INLINE_REQUEST_ERRORS } from '@core/interceptors/api-request';
import { CatalogApi } from './catalog.api';
import { ReferenceApi } from './reference.api';

describe('ReferenceApi currency reads', () => {
  const yen = { id: 87, code: 'JPY', name: 'Yen', symbol: null };
  const pagination = { mode: 'offset', current_page: 1, last_page: 1, total: 1, per_page: 24, from: 1, to: 1 };
  let reference: ReferenceApi;
  let http: HttpTestingController;
  const pageRequest = () => http.expectOne((req) => req.url.endsWith('/currencies'));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    reference = TestBed.inject(ReferenceApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('keeps the shared first-page request inline and accepts an explicitly empty catalogue', () => {
    const next = vi.fn();
    reference.currencyPage().subscribe(next);
    const first = pageRequest();
    expect(first.request.context.get(INLINE_REQUEST_ERRORS)).toBe(true);
    expect(first.request.params.get('page')).toBe('1');
    first.flush({ data: { data: [], pagination: { ...pagination, total: 0, from: null, to: null } } });
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ items: [] }));
  });

  it.each([
    ['empty envelope', {}],
    ['missing pagination', { data: [] }],
    ['missing rows', { pagination }],
    ['wrong count', { data: [], pagination }],
    ['wrong last page', { data: [yen], pagination: { ...pagination, last_page: 2 } }],
    ['wrong range', { data: [yen], pagination: { ...pagination, from: 2 } }],
    ['invalid size', { data: [yen], pagination: { ...pagination, per_page: 0 } }],
    ['invalid ID', { data: [{ ...yen, id: 0 }], pagination }],
    ['missing name', { data: [{ ...yen, name: null }], pagination }],
    ['invalid code', { data: [{ ...yen, code: '' }], pagination }],
    ['duplicate row', { data: [yen, yen], pagination: { ...pagination, total: 2, to: 2 } }],
  ])('rejects %s without caching the failed response', (_, data) => {
    const error = vi.fn();
    reference.currencyPage().subscribe({ error });
    pageRequest().flush({ data });
    expect(error).toHaveBeenCalledOnce();
    const next = vi.fn();
    reference.currencyPage().subscribe(next);
    pageRequest().flush({ data: { data: [yen], pagination } });
    expect(next).toHaveBeenCalledWith({ items: [yen], pagination });
  });

  it('rejects repeated pages instead of looping on the same data', () => {
    const error = vi.fn();
    reference.currencyPage(2).subscribe({ error });
    pageRequest().flush({ data: { data: [yen], pagination } });
    expect(error).toHaveBeenCalledOnce();
  });

  it.each([
    ['overlapping IDs', [{ ...yen, id: 27 }], {}],
    ['changed total', [yen, { ...yen, id: 91, code: 'SAR' }], { total: 4, to: 4 }],
    ['changed page size', [yen], { per_page: 1, last_page: 3, from: 2, to: 2 }],
  ] as const)('discards inconsistent currency pages on %s and reloads a clean list', (_, rows, changes) => {
    const catalog = TestBed.inject(CatalogApi);
    const pound = { ...yen, id: 27, code: 'GBP' };
    const dirham = { ...yen, id: 38, code: 'AED' };
    const first = { data: [pound, dirham], pagination: { ...pagination, per_page: 2, last_page: 2, total: 3, to: 2 } };
    const second = { ...first.pagination, current_page: 2, from: 3, to: 3 };
    const request = (page: number) =>
      http.expectOne((req) => req.url.endsWith('/currencies') && req.params.get('page') === String(page));
    // The footer already has page one and a separate lookup for the selected currency.
    reference.currencyPage().subscribe();
    request(1).flush({ data: first });
    reference.currency(87).subscribe();
    http.expectOne((req) => req.url.endsWith('/currencies/87')).flush({ data: yen });

    const error = vi.fn();
    const next = vi.fn();
    const list = catalog.currencies();
    list.subscribe({ next, error });
    request(2).flush({ data: { data: rows, pagination: { ...second, ...changes } } });
    expect(error).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();

    list.subscribe(next);
    request(1).flush({ data: first });
    request(2).flush({ data: { data: [yen], pagination: second } });
    expect(next).toHaveBeenCalledWith([pound, dirham, yen]);
    const detail = vi.fn();
    reference.currency(87).subscribe(detail);
    expect(detail).toHaveBeenCalledWith(yen);
  });

  it('handles a saved currency lookup inline and releases stalled reads for retry', () => {
    vi.useFakeTimers();
    const error = vi.fn();
    const detail = () => http.expectOne((req) => req.url.endsWith('/currencies/87'));
    reference.currency(87).subscribe({ error });
    const first = detail();
    expect(first.request.context.get(INLINE_REQUEST_ERRORS)).toBe(true);
    vi.advanceTimersByTime(10_001);
    expect(first.cancelled).toBe(true);
    expect(error).toHaveBeenCalledOnce();
    const next = vi.fn();
    reference.currency(87).subscribe(next);
    detail().flush({ data: yen });
    expect(next).toHaveBeenCalledWith(yen);
  });
});
