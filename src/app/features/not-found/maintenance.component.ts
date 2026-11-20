import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { IconComponent } from '@shared/icons';

/** Shown when `storefront/*` answers 503: the tenant is in maintenance mode. */
@Component({
  selector: 'app-maintenance',
  imports: [TranslatePipe, IconComponent],
  templateUrl: './maintenance.component.html',
  styleUrl: './maintenance.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MaintenanceComponent {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly message = this.maintenanceMessage();

  retry(): void {
    void this.router.navigateByUrl('/');
  }

  private maintenanceMessage(): string | null {
    const state = this.router.currentNavigation()?.extras.state ?? this.location.getState();
    const message = (state as { maintenanceMessage?: unknown } | null)?.maintenanceMessage;
    return typeof message === 'string' ? message.trim() || null : null;
  }
}
