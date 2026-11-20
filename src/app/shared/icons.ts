import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The storefront's one icon primitive: Remix Icon (line style) via the
 * trimmed `styles/_icons.scss` glyph sheet. Templates use semantic names
 * (`<app-icon name="arrow-right" />`); this map is the only place that knows
 * the Remix glyph. Arrows and chevrons mirror automatically in RTL.
 *
 * Icons are decorative (`aria-hidden`); the surrounding button or link
 * carries the accessible name.
 */
export const ICON_GLYPHS = {
  'arrow-down': 'ri-arrow-down-line',
  'arrow-left': 'ri-arrow-left-line',
  'arrow-right': 'ri-arrow-right-line',
  'arrow-up': 'ri-arrow-up-line',
  'arrow-up-right': 'ri-arrow-right-up-line',
  'badge-check': 'ri-verified-badge-line',
  bell: 'ri-notification-3-line',
  check: 'ri-check-line',
  'chevron-down': 'ri-arrow-down-s-line',
  'chevron-left': 'ri-arrow-left-s-line',
  'chevron-right': 'ri-arrow-right-s-line',
  clock: 'ri-time-line',
  copy: 'ri-file-copy-line',
  'credit-card': 'ri-bank-card-line',
  download: 'ri-download-2-line',
  eye: 'ri-eye-line',
  'eye-off': 'ri-eye-off-line',
  'file-down': 'ri-file-download-line',
  gift: 'ri-gift-line',
  heart: 'ri-heart-3-line',
  'heart-fill': 'ri-heart-3-fill',
  globe: 'ri-global-line',
  home: 'ri-home-5-line',
  house: 'ri-home-5-line',
  image: 'ri-image-line',
  'image-up': 'ri-image-add-line',
  'key-round': 'ri-key-2-line',
  languages: 'ri-translate-2',
  'layout-dashboard': 'ri-dashboard-line',
  'layout-grid': 'ri-layout-grid-line',
  'life-buoy': 'ri-lifebuoy-line',
  link: 'ri-link',
  list: 'ri-list-unordered',
  lock: 'ri-lock-line',
  'log-in': 'ri-login-box-line',
  'log-out': 'ri-logout-box-r-line',
  'map-pin': 'ri-map-pin-line',
  menu: 'ri-menu-line',
  'message-circle': 'ri-chat-1-line',
  minus: 'ri-subtract-line',
  moon: 'ri-moon-line',
  package: 'ri-box-3-line',
  'package-check': 'ri-checkbox-circle-line',
  paperclip: 'ri-attachment-2',
  pencil: 'ri-pencil-line',
  phone: 'ri-phone-line',
  plus: 'ri-add-line',
  'qr-code': 'ri-qr-code-line',
  receipt: 'ri-receipt-line',
  'receipt-text': 'ri-file-list-3-line',
  'rotate-ccw': 'ri-arrow-go-back-line',
  search: 'ri-search-line',
  'shopping-bag': 'ri-shopping-bag-3-line',
  'sliders-horizontal': 'ri-equalizer-line',
  sparkles: 'ri-sparkling-line',
  star: 'ri-star-line',
  'star-fill': 'ri-star-fill',
  sun: 'ri-sun-line',
  'thumbs-up': 'ri-thumb-up-line',
  'trash-2': 'ri-delete-bin-6-line',
  'triangle-alert': 'ri-error-warning-line',
  truck: 'ri-truck-line',
  upload: 'ri-upload-2-line',
  'user-round': 'ri-user-3-line',
  wallet: 'ri-wallet-3-line',
  warehouse: 'ri-building-2-line',
  x: 'ri-close-line',
} as const;

export type IconName = keyof typeof ICON_GLYPHS;

/** Glyphs that point along the reading direction and so flip in RTL. */
const DIRECTIONAL = new Set<string>([
  'arrow-left',
  'arrow-right',
  'arrow-up-right',
  'chevron-left',
  'chevron-right',
  'log-in',
  'log-out',
]);

@Component({
  selector: 'app-icon',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class]': 'glyph()',
    '[class.icon-directional]': 'directional()',
  },
})
export class IconComponent {
  /** Semantic icon name; unknown names render the neutral image glyph. */
  readonly name = input.required<string>();

  protected readonly glyph = computed(
    () => ICON_GLYPHS[this.name() as IconName] ?? ICON_GLYPHS.image,
  );
  protected readonly directional = computed(() => DIRECTIONAL.has(this.name()));
}
