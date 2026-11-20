import { HttpContext } from '@angular/common/http';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated, Pagination } from '@core/models/paginated.model';
import {
  CreditNote,
  Invoice,
  InvoicePaymentStatus,
  Order,
  OrderReturn,
  PayOrderResult,
  Payment,
  InvoicePaymentAction,
  Refund,
  ReturnEligibility,
  ReturnPreview,
  ReturnRequestPayload,
  ReturnShipment,
  ReturnShipmentPayload,
  Shipment,
  ShipmentTracking,
} from '@domain/models/commerce.model';
import { ApiClient, QueryParams } from './api-client.service';

export interface PhysicalProgress {
  packing_complete: boolean;
  all_dispatched: boolean;
  all_delivered: boolean;
  is_test: boolean;
  required_quantity: number;
  dispatched_quantity: number;
  delivered_quantity: number;
  dispatched_at: string | null;
  delivered_at: string | null;
  parcels: {
    shipment_id: number;
    quantity: number;
    dispatched: boolean;
    delivered: boolean;
    dispatched_at: string | null;
    delivered_at: string | null;
  }[];
}

export interface BuyerOrderChangeRequest {
  id: number;
  invoice_id: number;
  order_id: number;
  order_number: string;
  order_item_id: number;
  quantity: number;
  reason: string;
  decision: 'pending' | 'approved' | 'declined';
  revision: number;
  review_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  amendment: {
    id: number;
    status: 'pending' | 'settled' | 'attention' | 'abandoned';
    refund_status: 'not_started' | 'pending' | 'partial' | 'attention' | 'settled';
    refund_counts: { total: number; settled: number; failed: number };
  } | null;
}

export interface BuyerOrderChangeInput {
  version: 1;
  request_key: string;
  order_item_id: number;
  quantity: number;
  reason: string;
}

export interface BuyerOrderChangePage {
  items: BuyerOrderChangeRequest[];
  pagination: Pick<Pagination, 'current_page' | 'last_page' | 'per_page' | 'total'>;
}

export interface BuyerOrderChangeOrderPage extends BuyerOrderChangePage {
  eligible_items: { order_item_id: number; max_quantity: number }[];
}

interface PurchaseHistoryResponse<T> {
  data?: T[];
  items?: T[];
  pagination?: Pick<Pagination, 'total' | 'per_page' | 'current_page'> &
    Partial<Pick<Pagination, 'last_page' | 'from' | 'to'>> & { total_pages?: number };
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
    return this.api.getBlob(`invoices/${id}/pdf`).pipe(
      map((response) => {
        if (response.status === 202) return null;
        if (!response.body || response.body.type.split(';')[0] !== 'application/pdf') {
          throw new Error('The invoice response does not contain a PDF.');
        }
        return response.body;
      }),
    );
  }

  invoicePaymentAction(id: number | string): Observable<InvoicePaymentAction | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<InvoicePaymentAction>(`invoices/${id}/payment-action`, { context });
  }

  /**
   * `GET invoices/{id}/payment-status` — the gateway-return polling endpoint.
   * `GuestShoppingAccess` routes guests to the `guest/` variant, matching how
   * `invoice()` chooses its path. Silent: polling must never toast.
   */
  invoicePaymentStatus(id: number | string): Observable<InvoicePaymentStatus | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<InvoicePaymentStatus>(`invoices/${id}/payment-status`, { context });
  }

  resumeInvoicePayment(
    id: number | string,
    provider?: string,
  ): Observable<InvoicePaymentAction | undefined> {
    return this.api.post<InvoicePaymentAction>(
      `invoices/${id}/resume-payment`,
      provider ? { provider } : {},
    );
  }

  cancelOrder(invoiceId: number | string, orderId: number | string): Observable<Order | undefined> {
    return this.api.post<Order>(`invoices/${invoiceId}/orders/${orderId}/cancel`);
  }

  changeRequests(
    invoiceId: number,
    orderId: number,
    page: number,
  ): Observable<BuyerOrderChangeOrderPage | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<BuyerOrderChangeOrderPage>(
      `invoices/${invoiceId}/orders/${orderId}/change-requests`,
      {
        context,
        params: { page },
      },
    );
  }

  submitChangeRequest(
    invoiceId: number,
    orderId: number,
    input: BuyerOrderChangeInput,
  ): Observable<BuyerOrderChangeRequest | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.post<BuyerOrderChangeRequest>(
      `invoices/${invoiceId}/orders/${orderId}/change-requests`,
      input,
      { context },
    );
  }

  changeRequestHistory(page: number): Observable<BuyerOrderChangePage | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<BuyerOrderChangePage>('order-change-requests', {
      context,
      params: { page },
    });
  }

  creditNotes(params: QueryParams = {}): Observable<Paginated<CreditNote>> {
    return this.purchaseHistory<CreditNote>('credit-notes', params);
  }

  creditNote(id: number): Observable<CreditNote | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<CreditNote>(`credit-notes/${id}`, { context });
  }

  /* ---------- Payments ---------- */
  payments(params: QueryParams = {}): Observable<Paginated<Payment>> {
    return this.purchaseHistory<Payment>('payments', params);
  }

  payment(id: number | string): Observable<Payment | undefined> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<Payment>(`payments/${id}`, { context });
  }

  /** Retry / initiate payment for one order — gateways answer with `redirect_url`. */
  payOrder(
    orderId: number | string,
    paymentMethod?: string,
  ): Observable<PayOrderResult | undefined> {
    return this.api.post<PayOrderResult>(
      `orders/${orderId}/pay`,
      paymentMethod ? { payment_gateway: paymentMethod } : undefined,
    );
  }

  simulatePayment(
    paymentId: number,
    eventId: string,
    outcome: 'succeeded' | 'failed',
  ): Observable<Payment | undefined> {
    return this.api.post<Payment>(`payments/${paymentId}/simulate`, { event_id: eventId, outcome });
  }

  uploadProof(
    paymentId: number | string,
    proof: File,
    note?: string,
  ): Observable<Payment | undefined> {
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
      .pipe(
        map((result) => {
          if (Array.isArray(result)) return result;
          if (!result) return [];
          return 'data' in result ? result.data : [result];
        }),
      );
  }

  shipmentTracking(shipmentId: number | string): Observable<ShipmentTracking | undefined> {
    return this.api
      .get<ShipmentTracking | Shipment>(`shipments/${shipmentId}/tracking`)
      .pipe(
        map((result) =>
          result && 'id' in result ? { shipment: result, events: result.events } : result,
        ),
      );
  }

  track(shipmentId: number | string): Observable<ShipmentTracking | undefined> {
    return this.shipmentTracking(shipmentId);
  }

  /* ---------- Returns ---------- */
  returnEligibility(orderId: number | string): Observable<ReturnEligibility | undefined> {
    return this.api.get<ReturnEligibility>(`orders/${orderId}/return-eligibility`);
  }

  returnPreview(
    orderId: number | string,
    payload: ReturnRequestPayload,
  ): Observable<ReturnPreview | undefined> {
    return this.api.post<ReturnPreview>(`orders/${orderId}/returns/preview`, payload);
  }

  createReturn(
    orderId: number | string,
    payload: ReturnRequestPayload,
  ): Observable<OrderReturn | undefined> {
    return this.api.post<OrderReturn>(`orders/${orderId}/returns`, payload);
  }

  returns(params: QueryParams = {}): Observable<Paginated<OrderReturn>> {
    return this.api.list<OrderReturn>('returns', { params });
  }

  getReturn(id: number | string): Observable<OrderReturn | undefined> {
    return this.api.get<OrderReturn>(`returns/${id}`);
  }

  returnShipment(
    id: number | string,
    payload: ReturnShipmentPayload,
    idempotencyKey: string,
  ): Observable<ReturnShipment | undefined> {
    return this.api.post<ReturnShipment>(`returns/${id}/shipment`, payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  /* ---------- Refunds ---------- */
  refunds(params: QueryParams = {}): Observable<Paginated<Refund>> {
    return this.purchaseHistory<Refund>('refunds', params);
  }

  refund(id: number | string): Observable<Refund | undefined> {
    return this.api.get<Refund>(`refunds/${id}`);
  }

  private purchaseHistory<T>(path: string, params: QueryParams): Observable<Paginated<T>> {
    const context = new HttpContext().set(SILENT_BACKGROUND_REQUEST, true);
    return this.api.get<PurchaseHistoryResponse<T>>(path, { params, context }).pipe(
      map((response) => {
        const items = response?.data ?? response?.items;
        const pagination = response?.pagination;
        const lastPage = pagination?.last_page ?? pagination?.total_pages;
        if (
          !Array.isArray(items) ||
          !pagination ||
          lastPage === undefined ||
          !Number.isSafeInteger(lastPage) ||
          lastPage < 1 ||
          !Number.isSafeInteger(pagination.current_page) ||
          pagination.current_page < 1 ||
          !Number.isSafeInteger(pagination.per_page) ||
          pagination.per_page < 1 ||
          !Number.isSafeInteger(pagination.total) ||
          pagination.total < 0
        ) {
          throw new Error('Purchase history response is missing its page.');
        }

        return {
          items,
          pagination: {
            total: pagination.total,
            per_page: pagination.per_page,
            current_page: pagination.current_page,
            last_page: lastPage,
            from: pagination.from ?? null,
            to: pagination.to ?? null,
          },
        };
      }),
    );
  }
}
