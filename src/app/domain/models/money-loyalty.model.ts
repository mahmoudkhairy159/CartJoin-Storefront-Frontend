/* ---------- Wallet (`GET wallet/accounts`) ---------- */
export interface WalletAccount {
  public_id: string;
  currency: { id: number; code: string } | null;
  available_balance: string;
  held_balance: string;
  posted_balance: string;
  status: { value: number; name: string; label: string };
}
export interface WalletCashback {
  order_id: number;
  currency_id: number;
  currency_code?: string | null;
  basis_points: number;
  status: 'pending' | 'posted' | 'recovery';
  expected_amount: string;
  posted_amount: string;
}

export interface WalletLedgerEntry {
  public_id: string;
  entry_type: { value: number; name: string; label: string };
  direction: 'credit' | 'debit';
  amount: string;
  balance_after: string;
  description?: string | null;
  effective_at: string | null;
  created_at: string;
}
/**
 * `POST cart/wallet/preview` — mirrors WalletPreviewResult (Modules/Wallet).
 * `policy_checksum` + `currency_id` are required by `PUT cart/wallet` (apply).
 */
export interface WalletPreview {
  eligible: boolean;
  requested_amount: string;
  maximum_wallet_amount: string;
  wallet_amount: string;
  external_remainder: string;
  currency_id: number;
  policy_checksum: string;
  reason_codes?: string[];
  quote_revision?: string;
  spend_limit_percent?: number;
  spend_limit_amount?: string;
}

/* ---------- Loyalty (`GET loyalty/account`) ---------- */
export interface LoyaltyTier {
  id: number;
  name: string;
  threshold_points: number;
  multiplier?: string;
  perks?: string[];
}

export interface LoyaltyAccount {
  points_balance: number;
  reserved_points: number;
  available_points: number;
  lifetime_points_earned: number;
  qualifying_points: number;
  qualification_metric?: number | null;
  redemption_increment?: number;
  tier?: LoyaltyTier | null;
  next_tier?: LoyaltyTier | null;
  /** Full ladder when the resource includes it (else built from tier + next_tier). */
  tiers?: LoyaltyTier[];
  member_since?: string | null;
  program?: { name: string; points_per_currency?: string; redemption_rate?: string } | null;
  expiring?: LoyaltyExpiringBucket[];
}

/** `GET loyalty/expiring-points` */
export interface LoyaltyExpiringBucket {
  points: number;
  expires_at: string;
}

export interface LoyaltyTransaction {
  public_id: string;
  effective_at: string | null;
  type: string;
  type_label?: string;
  points: number;
  reference?: string | null;
  description?: string | null;
}

/**
 * `POST cart/loyalty-redemption/preview` — mirrors RedemptionPreviewResult
 * (Modules/Loyalty). `policy_checksum` is required by the apply call.
 */
export interface LoyaltyRedemptionPreview {
  requested_points: number;
  applicable_points: number;
  applicable_value: string;
  cap_reason?: string | null;
  expiry_impact?: Record<string, unknown> | null;
  policy_checksum: string;
  payable_remainder: string;
}

/* ---------- Gift cards ---------- */
export interface GiftCard {
  public_id: string;
  masked_code: string;
  initial_balance: string;
  current_balance: string;
  currency_id: number;
  currency?: string | null;
  status: string;
  type?: string;
  expires_at?: string | null;
  transactions?: GiftCardTransaction[];
}

export interface GiftCardValidation {
  usable: boolean;
  available_amount?: string | null;
  masked_code?: string | null;
  public_id?: string | null;
  currency?: string;
  message?: string;
}

export interface GiftCardTransaction {
  type: string;
  type_id: number;
  amount: string;
  balance_after: string;
  effective_at: string | null;
}

export interface GiftCardOffer {
  public_id: string;
  name: string;
  amount: string;
  currency_id: number;
  currency_code: string;
}

export interface GiftCardPurchaseInput {
  offer_id: string;
  recipient_email: string;
  recipient_name?: string;
  gift_message?: string;
  deliver_at?: string;
  billing_address_id: number;
  payment_method: 'paymob';
  idempotency_key: string;
}

export interface GiftCardPurchase {
  public_id: string;
  status: 'pending_payment' | 'active' | 'cancelled' | 'refunded' | 'review' | 'refund_pending' | 'reversed';
  invoice_id: number;
  order_id: number;
  amount: string;
  currency_id: number;
  currency_code?: string | null;
  deliver_at?: string | null;
}
