import { AddressType } from '@domain/enums/order-status.enum';

/** `GET me/get` */
export interface Customer {
  id: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  image_url?: string | null;
  language?: 'en' | 'ar';
  dark_mode?: boolean;
  currency_id?: number | null;
  created_at?: string;
}

/** `POST me/update` */
export interface UpdateProfilePayload {
  name: string;
  phone?: string | null;
}

/** `POST/PUT me/addresses` — area ids + one street `address` string; the backend resolves labels. */
export interface AddressPayload {
  type?: AddressType;
  label?: string | null;
  first_name?: string;
  last_name?: string;
  phone?: string;
  /** Required by the backend: the street address as one string (line1 + line2). */
  address: string;
  country_id: number;
  state_id?: number | null;
  city_id?: number | null;
  postal_code?: string | null;
  is_default_shipping?: boolean;
  is_default_billing?: boolean;
}

/** `me/addresses` — country → state → city come from the Area module. */
export interface CustomerAddress {
  id: number;
  type: AddressType;
  type_label?: string;
  label?: string | null;
  first_name?: string;
  last_name?: string;
  phone?: string;
  /** The backend stores one street string, not separate lines. */
  address?: string | null;
  address_line_1: string;
  address_line_2?: string | null;
  country_id?: number;
  state_id?: number;
  city_id?: number;
  country?: AreaEntry | null;
  state?: AreaEntry | null;
  city?: AreaEntry | null;
  postal_code?: string | null;
  is_default_shipping?: boolean;
  is_default_billing?: boolean;
  latitude?: string | null;
  longitude?: string | null;
}

export interface AreaEntry {
  id: number;
  name: string;
  code?: string | null;
  currency?: Currency | null;
}

/** `GET currencies` */
export interface Currency {
  id: number;
  code: string;
  name: string;
  symbol: string;
  is_default?: boolean;
}

/** Address shape sent with `POST checkout`. */
export interface CheckoutAddress {
  first_name: string;
  last_name: string;
  phone: string;
  address_line_1: string;
  address_line_2?: string;
  city: string;
  state: string;
  /** ISO-2 */
  country: string;
  postal_code?: string;
}
