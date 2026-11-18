import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { OrdersApi } from '@core/api/orders.api';
import { Payment } from '@domain/models/commerce.model';
import { TestPaymentComponent } from './test-payment.component';

describe('Test payment outcome recovery', () => {
  it('reuses an uncertain outcome key and prevents double submits', () => {
    const attempts: { id: string; response: Subject<Payment | undefined> }[] = [];
    TestBed.configureTestingModule({
      imports: [TestPaymentComponent],
      providers: [provideTranslateService(), { provide: OrdersApi, useValue: {
        simulatePayment: (_payment: number, id: string) => {
          const response = new Subject<Payment | undefined>();
          attempts.push({ id, response });
          return response;
        },
      } }],
    });
    const fixture = TestBed.createComponent(TestPaymentComponent);
    fixture.componentRef.setInput('paymentId', 123);
    const component = fixture.componentInstance;
    component.simulate('succeeded');
    component.simulate('succeeded');
    expect(attempts.length).toBe(1);
    attempts[0]!.response.error(new Error('Connection lost after submit'));
    component.simulate('succeeded');
    expect(attempts.length).toBe(2);
    expect(attempts[1]!.id).toBe(attempts[0]!.id);
    attempts[1]!.response.next({ id: 123, status: 'paid' } as Payment);
    attempts[1]!.response.complete();
    component.simulate('failed');
    expect(attempts.length).toBe(2);
    expect(component.finished()).toBe('succeeded');
  });
});
