import { environment } from '@env/environment';

/**
 * Placeholder photography (Unsplash CDN) used while a tenant has no media of
 * its own. Same ids as the design prototype. `photoUrl()` prefers the API
 * value and falls back to a deterministic placeholder so lists never show
 * empty tiles during the build-out.
 */
const U = (id: string, w = 900): string =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;

export const PLACEHOLDER = {
  hero: U('1441986300917-64674bd600d8', 1800),
  story: U('1452860606245-08befc0ff44b', 1200),
  story2: U('1578749556568-bc2c40e68b61', 1200),
  story3: U('1523293182086-7651a899d37f', 1200),
  products: [
    U('1590874103328-eac38a683ce7'),
    U('1578749556568-bc2c40e68b61'),
    U('1608248543803-ba4f8c70ae0b'),
    U('1522771739844-6a9f6d5f14af'),
    U('1627123424574-724758594e93'),
    U('1514432324607-a09d9b4aefdd'),
    U('1556228720-195a672e8a03'),
    U('1616594039964-ae9021a400a0'),
  ],
  categories: [
    U('1590874103328-eac38a683ce7'),
    U('1578749556568-bc2c40e68b61'),
    U('1556228720-195a672e8a03'),
    U('1512820790803-83ca734da794'),
    U('1522771739844-6a9f6d5f14af'),
    U('1515562141207-7a88fb7ce338'),
    U('1596040033229-a9821ebd058d'),
  ],
  vendors: [
    U('1531482615713-2afd69097998', 400),
    U('1565193566173-7a0ee3dbe261', 400),
    U('1519415387722-a1c3bbef716c', 400),
    U('1528458909336-e7a0adfed0d2', 400),
    U('1495446815901-a7297e633e8d', 400),
  ],
  branch: U('1441984904996-e0b6ba687e04'),
  flash: U('1483985988355-763728e1935b', 1800),
} as const;

export type PlaceholderKind = 'products' | 'categories' | 'vendors';

export function photoUrl(url: string | null | undefined, kind: PlaceholderKind, seed: number): string {
  if (url) {
    return url;
  }
  if (!environment.placeholderImages) {
    return '';
  }
  const pool = PLACEHOLDER[kind];
  return pool[Math.abs(seed) % pool.length] ?? '';
}

/** Gradient fallbacks (the prototype's `--c`) so a tile is never flat before the photo lands. */
export const GRADIENTS = [
  'linear-gradient(160deg,#5B2A17,#B98261)',
  'linear-gradient(160deg,#1E4D3A,#7FB69A)',
  'linear-gradient(160deg,#B7791F,#F1D592)',
  'linear-gradient(160deg,#2B4C7E,#9DB7D9)',
  'linear-gradient(160deg,#C8552D,#F6B26B)',
  'linear-gradient(160deg,#274E4A,#8FB8B3)',
  'linear-gradient(160deg,#8C3A6B,#E3A5C7)',
  'linear-gradient(160deg,#3D3A34,#A39C8E)',
] as const;

export function gradientFor(seed: number): string {
  return GRADIENTS[Math.abs(seed) % GRADIENTS.length] ?? GRADIENTS[0];
}
