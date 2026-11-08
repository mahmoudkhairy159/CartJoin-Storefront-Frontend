import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { MaintenanceComponent } from './maintenance.component';

describe('MaintenanceComponent', () => {
  it('shows the saved storefront message from navigation state as text', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'maintenance', component: MaintenanceComponent }]),
        provideTranslateService(),
      ],
    });
    const harness = await RouterTestingHarness.create();
    const message = 'Back at noon <please check again>';

    await TestBed.inject(Router).navigate(['/maintenance'], {
      state: { maintenanceMessage: message },
    });
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('p')?.textContent?.trim()).toBe(message);
  });
});
