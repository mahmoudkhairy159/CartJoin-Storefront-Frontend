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

export interface WalletPreview {
  applicable_amount: string;
  remaining_total: string;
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

export interface LoyaltyRedemptionPreview {
  points: number;
  value: string;
  remaining_total: string;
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
