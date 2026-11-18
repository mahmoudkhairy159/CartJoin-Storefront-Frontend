import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { OrdersApi, PhysicalProgress } from '@core/api/orders.api';
import { I18nService } from '@core/i18n/i18n.service';
import { OrderFulfillmentProgressComponent } from './order-fulfillment-progress.component';

describe('Customer physical progress', () => {
  it('shows partial units and test provenance, updates Arabic, and offers retry after a read failure', async () => {
    const source = new Subject<PhysicalProgress | undefined>();
    const language = signal<'en' | 'ar'>('en');
    const api = { fulfillmentProgress: vi.fn(() => source) };
    TestBed.configureTestingModule({ providers: [
      { provide: OrdersApi, useValue: api }, { provide: I18nService, useValue: { language } },
    ] });
    const fixture = TestBed.createComponent(OrderFulfillmentProgressComponent);
    fixture.componentRef.setInput('orderId', 7); fixture.componentRef.setInput('orderNumber', 'PREVIEW-7');
    fixture.detectChanges(); await fixture.whenStable();
    source.next({ packing_complete: true, all_dispatched: false, all_delivered: false, is_test: true,
      required_quantity: 3, dispatched_quantity: 1, delivered_quantity: 1, dispatched_at: null, delivered_at: null, parcels: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('1 / 3');
    expect(fixture.nativeElement.textContent).toContain('Test / preview');
    expect(fixture.nativeElement.textContent).toContain('does not confirm payment');
    language.set('ar'); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('تقدم التوصيل');
    source.error(new Error('offline')); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('غير متاح مؤقتاً');
    fixture.nativeElement.querySelector('button').click(); fixture.detectChanges(); await fixture.whenStable();
    expect(api.fulfillmentProgress).toHaveBeenCalledTimes(2);
  });  it.each(['en', 'ar'] as const)('shows unknown coverage after a unit refund invalidates packing in %s', async (locale) => {
    const source = new Subject<PhysicalProgress | undefined>();
    TestBed.configureTestingModule({ providers: [
      { provide: OrdersApi, useValue: { fulfillmentProgress: () => source } },
      { provide: I18nService, useValue: { language: () => locale } },
    ] });
    const fixture = TestBed.createComponent(OrderFulfillmentProgressComponent);
    fixture.componentRef.setInput('orderId', 7);
    fixture.detectChanges(); await fixture.whenStable();
    source.next({ packing_complete: false, all_dispatched: false, all_delivered: false, is_test: false,
      required_quantity: 2, dispatched_quantity: 0, delivered_quantity: 0, dispatched_at: null, delivered_at: null, parcels: [] });
    fixture.detectChanges();
    const values = [...fixture.nativeElement.querySelectorAll('dd')].map((node: Element) => node.textContent?.trim());
    expect(values).toEqual(['2', '—', '—']);
    expect(fixture.nativeElement.textContent).not.toContain('0 / 2');
    expect(fixture.nativeElement.textContent).not.toContain('0%');
    expect(fixture.nativeElement.textContent).toContain(locale === 'en' ? 'Verified parcel coverage is not available yet' : 'تغطية الشحنات الموثقة غير متاحة');
  });

});
