import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, Search } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { MagneticDirective, RevealDirective } from '@shared/effects';

/**
 * The giant outlined "4<em>0</em>4". Used both as the wildcard route and
 * inline by PDP / vendor / CMS pages when the API answers 404 (cross-tenant
 * resources are 404 by design, so this is a page state, never a toast).
 */
@Component({
  selector: 'app-not-found',
  imports: [RouterLink, TranslatePipe, RevealDirective, MagneticDirective, LucideAngularModule],
  providers: [provideLucideIcons({ Search })],
  templateUrl: './not-found.component.html',
  styleUrl: './not-found.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {}
