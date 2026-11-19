import { HttpContext } from '@angular/common/http';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import {
  CreditNote,
  Invoice,
  Order,
  OrderReturn,
  PayOrderResult,
  Payment,
  InvoicePaymentAction,
  Refund,
  ReturnEligibility,
  ReturnPreview,
  ReturnRequestPayload,
  ReturnShipmentPayload,
  Shipment,
  ShipmentTracking,
} from '@domain/models/commerce.model';
import { ApiClient, QueryParams } from './api-client.service';

export interface PhysicalProgress {
  packing_complete: boolean; all_dispatched: boolean; all_delivered: boolean; is_test: boolean;
  required_quantity: number; dispatched_quantity: number; delivered_quantity: number;
  dispatched_at: string | null; delivered_at: string | null;
  parcels: { shipment_id: number; quantity: number; dispatched: boolean; delivered: boolean;
    dispatched_at: string | null; delivered_at: string | null }[];
}

/**
 * Post-purchase surface: invoices (the customer-facing "order" is one invoice
 * that fans out into one order per vendor), payments, shipments and the
 * returns / refunds flow. Everything here needs a session.
 */
@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly api = inject(ApiClient);

  /* ---------- Invoices & orders ---------- */
  invoices(params: QueryParams = {}): Observable<Paginated<Invoice>> {
    return this.api.list<Invoice>('invoices', { params });
  }

  invoice(id: number | string): Observable<Invoice | undefined> {
    return this.api.get<Invoice>(`invoices/${id}`);
  }

  invoicePdf(id: number | string): Observable<Blob | null> {
    return this.api.getBlob(`invoices/${id}/pdf`).pipe(map((response) => {
      if (response.status === 202) return null;
      if (!response.body || response.body.type.split(';')[0] !== 'application/pdf') {
        throw new Error('The invoice response does not contain a PDF.');
      }
      return response.body;
    }));
  }

  invoicePaymentAction(id: number | string): Observable<InvoicePaymentAction | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<InvoicePaymentAction>(`invoices/${id}/payment-action`, { context });
  }

  resumeInvoicePayment(id: number | string, provider?: string): Observable<InvoicePaymentAction | undefined> {
    return this.api.post<InvoicePaymentAction>(`invoices/${id}/resume-payment`, provider ? { provider } : {});
  }

  cancelOrder(invoiceId: number | string, orderId: number | string): Observable<Order | undefined> {
    return this.api.post<Order>(`invoices/${invoiceId}/orders/${orderId}/cancel`);
  }

  creditNotes(params: QueryParams = {}): Observable<Paginated<CreditNote>> {
    return this.api.list<CreditNote>('credit-notes', { params });
  }

  /* ---------- Payments ---------- */
  payments(params: QueryParams = {}): Observable<Paginated<Payment>> {
    return this.api.list<Payment>('payments', { params });
  }

  payment(id: number | string): Observable<Payment | undefined> {
    return this.api.get<Payment>(`payments/${id}`);
  }

  /** Retry / initiate payment for one order — gateways answer with `redirect_url`. */
  payOrder(orderId: number | string, paymentMethod?: string): Observable<PayOrderResult | undefined> {
    return this.api.post<PayOrderResult>(`orders/${orderId}/pay`, paymentMethod ? { payment_gateway: paymentMethod } : undefined);
  }

  simulatePayment(paymentId: number, eventId: string, outcome: 'succeeded' | 'failed'): Observable<Payment | undefined> {
    return this.api.post<Payment>(`payments/${paymentId}/simulate`, { event_id: eventId, outcome });
  }

  uploadProof(paymentId: number | string, proof: File, note?: string): Observable<Payment | undefined> {
    const body = new FormData();
    body.append('proof', proof);
    if (note) {
      body.append('note', note);
    }
    return this.api.post<Payment>(`payments/${paymentId}/proof`, body);
  }

  fulfillmentProgress(orderId: number): Observable<PhysicalProgress | undefined> {
    return this.api.get<PhysicalProgress>(`shipments/orders/${orderId}/progress`);
  }

  /* ---------- Shipments ---------- */
  shipmentsForOrder(orderId: number | string): Observable<Shipment[]> {
    return this.api
      .get<Shipment[] | Shipment | { data: Shipment[] }>(`shipments/orders/${orderId}`)
      .pipe(map((result) => {
        if (Array.isArray(result)) return result;
        if (!result) return [];
        return 'data' in result ? result.data : [result];
      }));
  }

  shipmentTracking(shipmentId: number | string): Observable<ShipmentTracking | undefined> {
    return this.api.get<ShipmentTracking | Shipment>(`shipments/${shipmentId}/tracking`).pipe(
      map((result) => result && 'id' in result ? { shipment: result, events: result.events } : result),
    );
  }

  track(shipmentId: number | string): Observable<ShipmentTracking | undefined> {
    return this.shipmentTracking(shipmentId);
  }

  /* ---------- Returns ---------- */
  returnEligibility(orderId: number | string): Observable<ReturnEligibility | undefined> {
    return this.api.get<ReturnEligibility>(`orders/${orderId}/return-eligibility`);
  }

  returnPreview(orderId: number | string, payload: ReturnRequestPayload): Observable<ReturnPreview | undefined> {
    return this.api.post<ReturnPreview>(`orders/${orderId}/returns/preview`, payload);
  }

  createReturn(orderId: number | string, payload: ReturnRequestPayload): Observable<OrderReturn | undefined> {
    return this.api.post<OrderReturn>(`orders/${orderId}/returns`, payload);
  }

  returns(params: QueryParams = {}): Observable<Paginated<OrderReturn>> {
    return this.api.list<OrderReturn>('returns', { params });
  }

  getReturn(id: number | string): Observable<OrderReturn | undefined> {
    return this.api.get<OrderReturn>(`returns/${id}`);
  }

  returnShipment(id: number | string, payload: ReturnShipmentPayload): Observable<OrderReturn | undefined> {
    return this.api.post<OrderReturn>(`returns/${id}/shipment`, payload);
  }

  /* ---------- Refunds ---------- */
  refunds(params: QueryParams = {}): Observable<Paginated<Refund>> {
    return this.api.list<Refund>('refunds', { params });
  }

  refund(id: number | string): Observable<Refund | undefined> {
    return this.api.get<Refund>(`refunds/${id}`);
  }
}
