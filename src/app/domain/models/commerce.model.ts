import type { Pagination } from '@core/models/paginated.model';
import {
  InvoiceStatus,
  OrderStatus,
  PaymentStatus,
  RefundDestination,
  RefundFundingRail,
  RefundMethod,
  RefundStatus,
  ReturnStatus,
  ShippingStatus,
} from '@domain/enums/order-status.enum';
import { Product, ProductVariant, VendorSummary } from './catalog.model';
import { CheckoutAddress } from './customer.model';

/* ---------- Cart (`GET cart`) ---------- */
export interface CartItemIssue {
  code: string;
  message: string;
}

export type CartFlashReason = 'sold_out' | 'quantity_exceeds_remaining' | 'sign_in_required' |
  'buyer_limit_exceeded' | 'better_price_available' | 'campaign_unavailable';

export interface CartFlashOffer {
  campaign_id: number;
  enrollment_id: number;
  sale_price: string;
  remaining_quantity: number | null;
  per_buyer_limit: number | null;
  starts_at: string | null;
  ends_at: string | null;
  applied: boolean;
  reason: CartFlashReason | null;
}

export interface CartItem {
  id: number;
  variant: ProductVariant;
  product: Pick<Product, 'id' | 'name' | 'slug'> & {
    vendor?: VendorSummary | null;
    image_url?: string | null;
  };
  sku: string;
  image?: string | null;
  quantity: number;
  unit_price: string;
  unit_discount?: string;
  line_total: string;
  is_available: boolean;
  issues?: CartItemIssue[];
  flash_sale?: CartFlashOffer | null;
}

export interface TenderProjection {
  gift_card_applications?: GiftCardApplication[];
  gift_card_total?: string;
  wallet_tender_total?: string;
  wallet_needs_refresh?: boolean;
  loyalty_discount_total?: string;
  external_payment_due?: string;
}

export interface BasketVersion {
  purchase_cycle: string;
  basket_version: number;
}

export interface Cart extends TenderProjection, Partial<BasketVersion> {
  id?: number;
  items: CartItem[];
  items_count: number;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  shipping_total: string;
  grand_total: string;
  coupon_code?: string | null;
  coupon_discount?: string;
  coupon_shipping_discount?: string;
  coupon_reason_code?: string | null;
  coupon_message?: string | null;
  coupon_pending_shipping?: boolean;
  currency_id?: number | null;
  wallet_applied?: string | null;
  wallet_hold_public_id?: string | null;
  loyalty_redemption?: { points: number; value: string } | null;
  currency: string;
  expires_at?: string | null;
  /** Show shipping progress only when the store supplies a positive threshold. */
  free_shipping_threshold?: string | null;
}

export interface GiftCardApplication {
  id: number;
  public_id: string;
  masked_code: string;
  amount: string;
  requested_amount: string;
  available_amount: string;
}

export interface ShippingEstimateRequest {
  address: { country: string; region?: string; city?: string; postal_code?: string };
}

export interface ShippingMethod {
  shipping_charges?: {
    buyer_shipping_quote_total: string;
    checkout_shipping_total: string;
    shipping_discount_total: string;
  };
  id: number;
  name: string;
  description?: string | null;
  cost: string;
  quote?: CheckoutQuote;
  eta_min_days?: number;
  eta_max_days?: number;
  vendor?: VendorSummary | null;
}

export interface CheckoutQuote extends TenderProjection, Partial<BasketVersion> {
  tender_revision?: string;
  subtotal: string;
  discount_total: string;
  coupon_discount: string;
  coupon_shipping_discount: string;
  tax_total: string;
  shipping_total: string;
  grand_total: string;
  revision: string;
  coupon_reason_code?: string | null;
  coupon_message?: string | null;
}

export interface CouponEvaluation {
  eligible: boolean;
  reason_code?: string | null;
  discount?: string | null;
  message?: string | null;
}

/* ---------- Checkout ---------- */
export type PaymentProvider = 'cod' | 'bank_transfer' | 'paymob';

export interface PaymentMethod {
  provider: PaymentProvider;
  label: string;
  sort_order?: number;
  is_test_adapter?: boolean;
  hosted_methods?: string[];
}

export interface CheckoutSummary extends BasketVersion {
  checkout_id: string;
  status: 'open' | 'expired' | 'confirmed' | 'superseded';
  created_at: string;
  expires_at: string | null;
  invoice_id: number | null;
  invoice_number: string | null;
  order_ids: number[];
  grand_total: string | null;
  currency: string | null;
  payment_status: string | null;
  can_retry: boolean;
}

export interface CheckoutRecovery {
  checkouts: CheckoutSummary[];
  purchase_cycle: string | null;
  basket_version: number | null;
}

export interface CheckoutPayload extends BasketVersion {
  checkout_id: string;
  tender_revision: string;
  wallet_hold_public_id?: string | null;
  email?: string;
  shipping_method_id: number;
  quoted_shipping_cost?: string;
  quote_revision: string;
  quoted_external_payment_due?: string;
  payment_method?: PaymentProvider | 'paymob_apple_pay';
  shipping_address: CheckoutAddress;
  billing_address?: CheckoutAddress;
  notes?: string;
}

export interface CheckoutResult {
  invoice: Invoice;
  payment: {
    status: string;
    redirect_url?: string | null;
    gateway_reference?: string | null;
    is_test?: boolean;
    payment_id?: number | null;
    proof_expires_at?: string | null;
  };
}

/* ---------- Invoices / orders (`GET invoices`) ---------- */
export interface Invoice {
  id: number;
  checkout_id?: string | null;
  /** Null while the invoice is DRAFT — the number is minted at issue time. */
  invoice_number: string | null;
  status: InvoiceStatus;
  document_status?: InvoiceStatus | null;
  status_label: string;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  shipping_total: string;
  grand_total: string;
  /** Set when the invoice is issued; null while DRAFT. */
  issued_at?: string | null;
  /** Server-quoted settled / remaining amounts (decimal strings, when present). */
  amount_paid?: string | null;
  amount_credited?: string | null;
  amount_due?: string | null;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  currency?: string;
  due_at?: string | null;
  paid_at?: string | null;
  pdf_ready?: boolean;
  created_at: string;
  orders?: Order[];
  items?: InvoiceItem[];
  payment?: Payment | null;
  /** Full payment history on the invoice, when the resource includes it. */
  payments?: Payment[];
  payment_method?: PaymentProvider | string | null;
  payment_method_label?: string | null;
  orders_count?: number;
  vendors_count?: number;
  credit_notes?: CreditNote[];
  /** Loyalty points this invoice earned / will earn on delivery. */
  points_earned?: number | null;
  idempotency_key?: string | null;
}

/**
 * `GET invoices/{id}/payment-status` — the polling contract for the gateway
 * return page. Query params from the redirect are never proof of payment;
 * this server payload is the only status source.
 */
export interface InvoicePaymentStatus {
  invoice_id: number;
  invoice_status: InvoiceStatus | string;
  invoice_number: string | null;
  payment_status: PaymentStatus | string | null;
  amount_due: string;
  currency_code: string;
  can_retry: boolean;
  retry_deadline: string | null;
}

export interface InvoiceItem {
  id: number;
  order_id?: number;
  order_item_id?: number;
  product_id?: number;
  product_slug?: string | null;
  variant_id?: number;
  sku?: string | null;
  product_name: string;
  variant_name?: string | null;
  image?: string | null;
  vendor?: VendorSummary | null;
  quantity: number;
  unit_price: string;
  discount?: string;
  line_total: string;
  /** True once the customer has posted a review for this purchase. */
  reviewed?: boolean;
}

export interface Order {
  currency?: string;
  id: number;
  order_number: string;
  /** The resource emits enum names as strings ('delivered'); older ints may still appear. */
  status: OrderStatus | string;
  status_label?: string;
  shipping_status?: ShippingStatus;
  shipping_status_label?: string;
  payment_status?: PaymentStatus;
  vendor?: VendorSummary | null;
  items?: InvoiceItem[];
  subtotal?: string;
  grand_total?: string;
  can_cancel?: boolean;
  can_return?: boolean;
  shipment?: Shipment | null;
  invoice_id?: number;
  invoice_number?: string;
  shipping_address?: Partial<CheckoutAddress> & { label?: string | null };
  delivered_at?: string | null;
  created_at?: string;
}

/* ---------- Payments ---------- */
export interface Payment {
  id: number;
  reference?: string | null;
  provider: PaymentProvider;
  provider_label?: string;
  status: PaymentStatus | string;
  status_label?: string;
  amount: string;
  currency?: string;
  invoice_id?: number | null;
  invoice_number?: string | null;
  retry_order_id?: number | null;
  retry_available?: boolean;
  has_proof?: boolean;
  is_test?: boolean;
  test_actions_available?: boolean;
  order_id?: number;
  order_number?: string;
  masked_card?: string | null;
  proof_url?: string | null;
  proof_expires_at?: string | null;
  /** Bank-transfer instructions (`bank_transfer` provider only). */
  bank_details?: { bank_name?: string; iban?: string; account_name?: string; reference?: string } | null;
  created_at: string;
}

export interface InvoicePaymentAction {
  reason_code?: string | null;
  state: 'ready' | 'requires_action' | 'awaiting_confirmation' | 'reconciling' | 'paid' | 'closed';
  provider: string | null;
  redirect_url: string | null;
  proof_required: boolean;
  proof_expires_at?: string | null;
  test_actions_available?: boolean;
  payment_id: number | null;
}

/** `POST orders/{order}/pay` — a gateway may hand back a redirect. */
export interface PayOrderResult {
  is_test?: boolean;
  payment_id?: number | null;
  payment?: Payment;
  redirect_url?: string | null;
  status?: string;
}

export interface CreditNote {
  id: number;
  credit_note_number: string;
  grand_total: string;
  currency?: string | null;
  invoice_id?: number;
  invoice_number?: string;
  issued_at?: string;
  pdf_ready?: boolean;
  created_at: string;
}

/* ---------- Shipments ---------- */
export interface ShipmentEvent {
  is_verified?: boolean;
  is_test?: boolean;
  status: number | string;
  description?: string | null;
  location?: string | null;
  occurred_at: string;
}

export interface Shipment {
  id: number;
  order_id?: number;
  order_number?: string;
  carrier?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  status: number | string;
  status_label?: string;
  verified_status?: number | null;
  verified_status_at?: string | null;
  delivery_exception?: { state: string; occurred_at: string; attempt_count: number } | null;
  is_voided?: number | boolean;
  shipped_at?: string | null;
  delivered_at?: string | null;
  estimated_delivery_at?: string | null;
  /** Human window such as "10:00–14:00" when the carrier provides one. */
  eta_window?: string | null;
  courier_name?: string | null;
  courier_phone?: string | null;
  weight?: string | null;
  origin_label?: string | null;
  destination_label?: string | null;
  items?: InvoiceItem[];
  events?: ShipmentEvent[];
}

/** `GET shipments/{id}/track` — the shipment plus the carrier's event feed. */
export interface ShipmentTracking {
  shipment?: Shipment;
  carrier?: string | null;
  tracking_number?: string | null;
  status?: string;
  status_label?: string;
  estimated_delivery_at?: string | null;
  events?: ShipmentEvent[];
}

/* ---------- Returns / refunds ---------- */
export interface ReturnEligibility {
  eligible: boolean;
  window_days: number;
  expires_at?: string | null;
  reasons: string[];
  lines: ReturnEligibleLine[];
}

export interface ReturnEligibleLine {
  order_item_id: number;
  eligible?: boolean;
  reason?: string | null;
  product_name?: string;
  variant_name?: string | null;
  image?: string | null;
  quantity?: number;
  /** Quantity still returnable (defaults to `quantity`). */
  returnable_quantity?: number;
  unit_price?: string;
}

export interface ReturnRequestPayload {
  lines: { order_item_id: number; quantity: number }[];
  reason: string;
  notes?: string;
  refund_method: RefundMethod;
}

export interface ReturnPreview {
  eligibility: { eligible: boolean };
  available_refund_methods: RefundMethod[];
  refund: {
    requested_amount: string;
    legs: { funding_rail: number; destination: number; amount: string; settles_manually: boolean }[];
  } | null;
}

export interface OrderReturn {
  requested_refund_method?: RefundMethod | null;
  id: number;
  return_number: string;
  order_id?: number;
  order_number?: string;
  status: ReturnStatus;
  status_label?: string;
  reason?: string | null;
  reason_label?: string | null;
  note?: string | null;
  refund_method: RefundMethod;
  refund_method_label?: string;
  refund_amount?: string;
  bonus_amount?: string | null;
  items?: { order_item_id?: number; product_name?: string; quantity?: number; quantity_requested?: number; image?: string | null }[];
  shipments?: ReturnShipment[];
  shipment?: { carrier?: string; tracking_number?: string; label_url?: string } | null;
  rejection_reason?: string | null;
  closure_reason?: string | null;
  can_attach_shipment?: boolean;
  cancelled_at?: string | null;
  expires_at?: string | null;
  pickup?: { status: string; tracking_number?: string | null; observed_at?: string | null } | null;
  refund?: Refund | null;
  refund_progress?: 'pending' | 'partial' | 'attention' | 'settled' | null;
  replacement_order?: Order | null;
  created_at: string;
  updated_at?: string;
}

export interface ReturnShipment {
  id: number;
  carrier?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  shipped_at?: string | null;
  received_at?: string | null;
  missing_at?: string | null;
  label_url?: string | null;
}

export interface ReturnShipmentPayload {
  carrier: string;
  tracking_number: string;
}

export interface Refund {
  wallet_ledger_public_id?: string | null;
  id: number;
  reference?: string;
  amount: string;
  currency?: string | null;
  method?: RefundMethod;
  method_label?: string;
  status: RefundStatus;
  status_label?: string | null;
  destination?: RefundDestination | null;
  funding_rail?: RefundFundingRail | null;
  gift_card_destinations?: {
    card_public_id: string;
    masked_code: string;
    amount: string;
    kind: 'original_gift_card' | 'replacement_gift_card';
  }[];
  order_id?: number | null;
  order_number?: string | null;
  invoice_id?: number | null;
  invoice_number?: string | null;
  source_type?: string | null;
  credit_note_id?: number | null;
  credit_note_number?: string | null;
  retry_of_refund_id?: number | null;
  replacement_refund_id?: number | null;
  return_number?: string;
  settled_at?: string | null;
  created_at: string;
}

/* ---------- Wishlist ---------- */
export interface WishlistItem {
  variant: ProductVariant;
  product: Pick<Product, 'id' | 'name' | 'slug'> & { vendor?: VendorSummary | null };
  image?: string | null;
  price: string;
  is_available: boolean;
  added_at: string;
}

export interface Wishlist {
  items: WishlistItem[];
  items_count?: number;
  pagination?: Pagination;
  variant_ids?: number[];
}
