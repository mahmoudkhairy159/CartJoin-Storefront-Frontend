import { ChangeDetectionStrategy, Component, HostListener, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { I18nService } from '@core/i18n/i18n.service';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { FocusTrapDirective } from '@shared/effects';
import { IconComponent } from '@shared/icons';
@Component({
  selector: 'app-shopping-measurement-choice',
  imports: [TranslatePipe, FocusTrapDirective, IconComponent],
  templateUrl: './shopping-measurement-choice.component.html',
  styleUrl: './shopping-measurement-choice.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingMeasurementChoiceComponent {
  readonly measurement = inject(ShoppingMeasurementStore);
  readonly language = inject(I18nService).language;
  constructor() {
    this.measurement.load();
  }
  @HostListener('document:keydown.escape') close() {
    if (this.measurement.open()) {
      this.measurement.open.set(false);
    }
  }
}
