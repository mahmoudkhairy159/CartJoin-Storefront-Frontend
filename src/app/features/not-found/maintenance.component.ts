import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, RotateCcw } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { MagneticDirective, RevealDirective } from '@shared/effects';

/** Shown when `storefront/*` answers 503: the tenant is in maintenance mode. */
@Component({
  selector: 'app-maintenance',
  imports: [TranslatePipe, RevealDirective, MagneticDirective, LucideAngularModule],
  providers: [provideLucideIcons({ RotateCcw })],
  templateUrl: './maintenance.component.html',
  styleUrl: './maintenance.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MaintenanceComponent {
  private readonly router = inject(Router);

  retry(): void {
    void this.router.navigateByUrl('/');
  }
}
