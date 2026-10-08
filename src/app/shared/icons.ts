import { Provider } from '@angular/core';
import { LUCIDE_ICONS, LucideIconProvider, LucideIcons } from 'lucide-angular';

/**
 * Standalone-friendly icon registration for `lucide-angular`.
 *
 * `LucideAngularModule.pick({...})` returns a `ModuleWithProviders`, which a
 * standalone component's `imports` array rejects. Instead:
 *
 * ```ts
 * @Component({
 *   imports: [LucideAngularModule],
 *   providers: [provideLucideIcons({ Heart, ShoppingBag })],
 *   template: `<lucide-icon name="heart" />`,
 * })
 * ```
 *
 * Icon names in templates are kebab-case (`user-round` → `UserRound`).
 */
export function provideLucideIcons(icons: LucideIcons): Provider {
  return { provide: LUCIDE_ICONS, multi: true, useValue: new LucideIconProvider(icons) };
}
