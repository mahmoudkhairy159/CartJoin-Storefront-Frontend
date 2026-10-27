/* ---------- Wallet (`GET wallet/accounts`) ---------- */
export interface WalletAccount {
  public_id: string;
  label?: string | null;
  currency: string;
  posted_balance: string;
  held_balance: string;
  available_balance: string;
  status: 'active' | 'frozen' | 'closing' | 'closed' | string;
}

export interface WalletLedgerEntry {
  id: number;
  type: string;
  type_label?: string;
  amount: string;
  direction: 'credit' | 'debit';
  reference?: string | null;
  description?: string | null;
  posted_at: string;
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
  id: number;
  type: string;
  type_label?: string;
  points: number;
  reference?: string | null;
  description?: string | null;
  created_at: string;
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
  currency: string;
  status: string;
  type?: string;
  expires_at?: string | null;
  transactions?: { amount: string; type: string; created_at: string }[];
}

export interface GiftCardValidation {
  valid: boolean;
  current_balance?: string;
  currency?: string;
  message?: string;
}
