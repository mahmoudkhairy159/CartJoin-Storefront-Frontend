import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import {
  GiftCard,
  GiftCardValidation,
  LoyaltyAccount,
  LoyaltyExpiringBucket,
  LoyaltyTransaction,
  WalletAccount,
  WalletLedgerEntry,
} from '@domain/models/money-loyalty.model';
import { ApiClient, QueryParams } from './api-client.service';

/** Store credit (wallet), loyalty points and gift cards. */
@Injectable({ providedIn: 'root' })
export class MoneyApi {
  private readonly api = inject(ApiClient);

  /* ---------- Wallet ---------- */
  walletAccounts(): Observable<WalletAccount[]> {
    return this.api.list<WalletAccount>('wallet/accounts', { params: { per_page: 100 } })
      .pipe(map((page) => page.items));
  }

  walletAccount(publicId: string): Observable<WalletAccount | undefined> {
    return this.api.get<{account: WalletAccount}>(`wallet/accounts/${publicId}`)
      .pipe(map((response) => response?.account));
  }

  walletLedger(publicId: string, params: QueryParams = {}): Observable<Paginated<WalletLedgerEntry>> {
    return this.api.list<WalletLedgerEntry>(`wallet/accounts/${publicId}/ledger`, { params });
  }

  /* ---------- Loyalty ---------- */
  loyaltyAccount(): Observable<LoyaltyAccount | undefined> {
    return this.api.get<LoyaltyAccount>('loyalty/account');
  }

  /** `{ items: [], pagination }` envelope — `list()` normalises it. */
  loyaltyTransactions(params: QueryParams = {}): Observable<Paginated<LoyaltyTransaction>> {
    return this.api.list<LoyaltyTransaction>('loyalty/transactions', { params });
  }

  expiringPoints(): Observable<LoyaltyExpiringBucket[]> {
    return this.api
      .get<LoyaltyExpiringBucket[] | { data?: LoyaltyExpiringBucket[]; items?: LoyaltyExpiringBucket[] }>('loyalty/expiring-points')
      .pipe(map((result) => (Array.isArray(result) ? result : (result?.data ?? result?.items ?? []))));
  }

  /* ---------- Gift cards ---------- */
  validateGiftCard(code: string, currencyCode: string): Observable<GiftCardValidation | undefined> {
    return this.api.post<GiftCardValidation>('gift-cards/validate', { code, currency_code: currencyCode });
  }

  /** Assigns the gift card to the signed-in customer. */
  claimGiftCard(code: string): Observable<GiftCard | undefined> {
    return this.api.post<GiftCard>('gift-cards/claim', { code });
  }

  giftCards(params: QueryParams = {}): Observable<Paginated<GiftCard>> {
    return this.api.list<GiftCard>('gift-cards', { params });
  }

  giftCard(publicId: string): Observable<GiftCard | undefined> {
    return this.api.get<GiftCard>(`gift-cards/${publicId}`);
  }
}
