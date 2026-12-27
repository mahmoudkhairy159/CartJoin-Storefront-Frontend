/**
 * Integer-backed enums as persisted by the backend (`tinyInteger`, first value 1).
 * Source: each backend module's `App/Enums` folder. Labels come from the API (`*_label`) — these
 * files exist for status-driven UI (badge tone, timeline step), not display.
 */
export enum OrderStatus {
  Pending = 1,
  Confirmed = 2,
  Processing = 3,
  Shipped = 4,
  Delivered = 5,
  Cancelled = 6,
  RefundRequested = 7,
  Refunded = 8,
}

export enum PaymentStatus {
  Pending = 1,
  AwaitingConfirmation = 2,
  PendingApproval = 3,
  Paid = 4,
  Failed = 5,
  Refunded = 6,
  PartialRefund = 7,
  Expired = 8,
}

const paymentStatusNames: Record<PaymentStatus, string> = {
  [PaymentStatus.Pending]: 'pending',
  [PaymentStatus.AwaitingConfirmation]: 'awaiting_confirmation',
  [PaymentStatus.PendingApproval]: 'pending_approval',
  [PaymentStatus.Paid]: 'paid',
  [PaymentStatus.Failed]: 'failed',
  [PaymentStatus.Refunded]: 'refunded',
  [PaymentStatus.PartialRefund]: 'partial_refund',
  [PaymentStatus.Expired]: 'expired',
};

/** Payment currently emits string statuses. Accept older numeric responses too. */
export function paymentStatusKey(status: PaymentStatus | string): string {
  return typeof status === 'string' ? status : (paymentStatusNames[status] ?? '');
}

export enum ShippingStatus {
  Pending = 1,
  Processing = 2,
  Shipped = 3,
  Delivered = 4,
  Returned = 5,
}

export enum InvoiceStatus {
  Draft = 1,
  Issued = 2,
  Paid = 3,
  PartiallyPaid = 4,
  Cancelled = 5,
  Credited = 6,
  PartiallyCredited = 7,
}

const invoiceDocumentTitles: Record<InvoiceStatus, string> = {
  [InvoiceStatus.Draft]: 'account.invoiceDocument.draft',
  [InvoiceStatus.Issued]: 'account.invoiceDocument.unpaid',
  [InvoiceStatus.Paid]: 'account.invoiceDocument.paid',
  [InvoiceStatus.PartiallyPaid]: 'account.invoiceDocument.partiallyPaid',
  [InvoiceStatus.Cancelled]: 'account.invoiceDocument.cancelled',
  [InvoiceStatus.Credited]: 'account.invoiceDocument.credited',
  [InvoiceStatus.PartiallyCredited]: 'account.invoiceDocument.partiallyCredited',
};

export function invoiceDocumentTitle(status: InvoiceStatus, documentStatus?: InvoiceStatus | null): string {
  if (status === InvoiceStatus.Issued && documentStatus == null) return 'account.invoice';
  return invoiceDocumentTitles[documentStatus ?? status] ?? 'account.invoice';
}

const invoiceStatusNames: Record<number, string> = {
  [InvoiceStatus.Draft]: 'draft',
  [InvoiceStatus.Issued]: 'issued',
  [InvoiceStatus.Paid]: 'paid',
  [InvoiceStatus.PartiallyPaid]: 'partially_paid',
  [InvoiceStatus.Cancelled]: 'cancelled',
  [InvoiceStatus.Credited]: 'credited',
  [InvoiceStatus.PartiallyCredited]: 'partially_credited',
};

/** The payment-status resource serializes integer invoice codes as decimal strings. */
export function invoiceStatusKey(status: InvoiceStatus | string): string {
  if (typeof status === 'string' && !/^[1-9]\d*$/.test(status)) return status.toLowerCase();
  return invoiceStatusNames[Number(status)] ?? '';
}

export enum ReturnStatus {
  Pending = 1,
  Approved = 2,
  Rejected = 3,
  Received = 4,
  Restocked = 5,
  Refunded = 6,
  Exchanged = 7,
  Cancelled = 8,
  Expired = 9,
}

export enum RefundMethod {
  OriginalPayment = 1,
  StoreCredit = 2,
  Exchange = 3,
}

export enum RefundStatus {
  Pending = 1,
  ManualPending = 2,
  Succeeded = 3,
  Failed = 4,
}

export enum RefundFundingRail {
  External = 1,
  Wallet = 2,
  GiftCard = 3,
}

export enum RefundDestination {
  OriginalPayment = 1,
  Wallet = 2,
}

export enum AddressType {
  Home = 1,
  Work = 2,
  Other = 3,
}

export type BadgeTone = 'pending' | 'ok' | 'info' | 'bad' | 'accent';

export function paymentStatusTone(status: PaymentStatus | string): BadgeTone {
  switch (paymentStatusKey(status)) {
    case 'paid':
      return 'ok';
    case 'failed':
    case 'expired':
      return 'bad';
    case 'refunded':
    case 'partial_refund':
      return 'info';
    default:
      return 'pending';
  }
}

/** Order status → badge tone (design: pending/confirmed/processing → pending, shipped → info …). */
export function orderStatusTone(status: OrderStatus | string): BadgeTone {
  const key = typeof status === 'string' ? status.toLowerCase() : OrderStatus[status]?.toLowerCase();
  switch (key) {
    case 'shipped':
      return 'info';
    case 'delivered':
    case 'refunded':
      return 'ok';
    case 'cancelled':
      return 'bad';
    case 'refundrequested':
    case 'refund_requested':
      return 'accent';
    default:
      return 'pending';
  }
}

/** Timeline index for the 5-step order tracker (Pending → Delivered); -1 when off-path. */
export function orderStep(status: OrderStatus | string): number {
  const key = typeof status === 'string' ? status.toLowerCase() : OrderStatus[status]?.toLowerCase();
  return ['pending', 'confirmed', 'processing', 'shipped', 'delivered'].indexOf(key ?? '');
}
