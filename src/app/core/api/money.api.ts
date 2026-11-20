import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import {
  GiftCard,
  GiftCardValidation,
  LoyaltyAccount,
  LoyaltyExpiringBucket,
  LoyaltyTransaction,
  WalletCashback,
  WalletAccount,
  WalletLedgerEntry,
} from '@domain/models/money-loyalty.model';
import type { GiftCardOffer, GiftCardPurchase, GiftCardPurchaseInput } from '@domain/models/money-loyalty.model';
import { ApiClient, QueryParams } from './api-client.service';

/** Store credit (wallet), loyalty points and gift cards. */
@Injectable({ providedIn: 'root' })
export class MoneyApi {
  private readonly api = inject(ApiClient);

  /* ---------- Wallet ---------- */
  walletAccounts(): Observable<WalletAccount[]> {
    const load = (page: number) => this.api.list<WalletAccount>('wallet/accounts', { params: {page, per_page: 100} });
    return load(1).pipe(
      expand(result => result.pagination.current_page < result.pagination.last_page ? load(result.pagination.current_page + 1) : EMPTY),
      reduce((all, result) => all.concat(result.items), [] as WalletAccount[]),
    );
  }

  walletAccount(publicId: string): Observable<WalletAccount | undefined> {
    return this.api.get<{account: WalletAccount}>(`wallet/accounts/${publicId}`)
      .pipe(map((response) => response?.account));
  }

  cashback(page = 1) {
    return this.api.get<{items: WalletCashback[]; current_page: number; last_page: number}>('wallet/cashback', {params: {page}});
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
      .get<LoyaltyExpiringBucket[] | { buckets?: LoyaltyExpiringBucket[]; data?: LoyaltyExpiringBucket[]; items?: LoyaltyExpiringBucket[] }>('loyalty/expiring-points')
      .pipe(map((result) => (Array.isArray(result) ? result : (result?.buckets ?? result?.data ?? result?.items ?? []))));
  }

  /* ---------- Gift cards ---------- */
  validateGiftCard(code: string, currencyCode: string): Observable<GiftCardValidation | undefined> {
    return this.api.post<GiftCardValidation>('gift-cards/validate', { code, currency_code: currencyCode })
      .pipe(map((result) => result ? { ...result, currency: currencyCode } : undefined));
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

  giftCardOffers(params: QueryParams = {}): Observable<Paginated<GiftCardOffer>> {
    return this.api.list<GiftCardOffer>('gift-card-offers', { params });
  }

  purchaseGiftCard(payload: GiftCardPurchaseInput): Observable<GiftCardPurchase | undefined> {
    return this.api.post<GiftCardPurchase>('gift-card-purchases', payload);
  }

  giftCardPurchase(publicId: string): Observable<GiftCardPurchase | undefined> {
    return this.api.get<GiftCardPurchase>(`gift-card-purchases/${publicId}`);
  }

  giftCardPurchases(params: QueryParams = {}): Observable<Paginated<GiftCardPurchase>> {
    return this.api.list<GiftCardPurchase>('gift-card-purchases', { params });
  }
}
