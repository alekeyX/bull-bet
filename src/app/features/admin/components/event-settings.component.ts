import { ChangeDetectionStrategy, Component, effect, inject, untracked } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { bsToCents } from '../../../core/utils/money';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { adminActionRunner } from './admin-action';

@Component({
  selector: 'app-event-settings',
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <div class="card demo-lock">
        <app-icon name="lock" [size]="22" />
        <p><strong>Modo DEMO</strong> · créditos simulados equivalentes a Bs. El dinero real, los pagos y los retiros están bloqueados también en la base de datos hasta verificar los requisitos legales en Bolivia.</p>
      </div>

      <form class="card stack-sm" [formGroup]="form" (ngSubmit)="save()">
        <h3 class="card-title"><app-icon name="settings" /> Configuración del evento</h3>
        <label class="field">
          <span>Nombre del evento</span>
          <input class="input" formControlName="name" maxlength="80" />
        </label>
        <div class="grid-2">
          <label class="field">
            <span>Saldo inicial (Bs)</span>
            <input class="input num" type="number" inputmode="numeric" min="5" step="1" formControlName="initialBalanceBs" />
          </label>
          <label class="field">
            <span>Apuesta mínima (Bs)</span>
            <input class="input num" type="number" inputmode="numeric" min="5" step="1" formControlName="minimumBetBs" />
          </label>
        </div>
        <p class="hint">El saldo inicial solo puede cambiarse antes de la primera apuesta; el cambio se registra como ajuste en el libro de cada participante. La apuesta mínima nunca puede ser menor que Bs 5.</p>
        <div class="rules">
          <p class="label">Cómo se reparte</p>
          <p class="hint">
            Cada tipo de apuesta (el tiempo y cada especial de Sí/No) tiene su propio pozo. Al liquidar, ese pozo
            se reparte entre todas las apuestas acertadas en proporción a lo apostado: quien apostó el doble cobra el doble.
            Los centavos del redondeo van a las apuestas acertadas confirmadas primero. Si nadie acierta, decides tú
            (devolver o entregar a alguien).
          </p>
        </div>
        <button type="submit" class="btn btn-gold btn-block" [disabled]="form.invalid || action.busy()">
          Guardar configuración
        </button>
      </form>

      <div class="card stack-sm">
        <h3 class="card-title"><app-icon name="flag" /> Finalizar evento</h3>
        <p class="muted">Congela el ranking final. Antes hay que liquidar o cancelar las rondas en curso; las rondas pendientes se cancelan.</p>
        <button type="button" class="btn btn-danger" [disabled]="action.busy() || game.event()?.status === 'FINISHED'" (click)="finish()">
          {{ game.event()?.status === 'FINISHED' ? 'Evento finalizado' : 'Finalizar evento' }}
        </button>
      </div>
    </div>
  `,
  styles: `
    .demo-lock { display: flex; gap: 12px; align-items: flex-start; border-color: rgba(233, 180, 76, 0.5); }
    .demo-lock app-icon { color: var(--warning); margin-top: 2px; }
    .rules { padding: 10px 12px; border-radius: 12px; border: 1px dashed var(--border); }
    .rules .hint { margin: 4px 0 0; }
  `,
})
export class EventSettingsComponent {
  private readonly api = inject(AdminApiService);
  protected readonly game = inject(GameStateService);
  protected readonly action = adminActionRunner();
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    initialBalanceBs: [100, [Validators.required, Validators.min(5), Validators.max(1_000_000)]],
    minimumBetBs: [5, [Validators.required, Validators.min(5)]],
  });

  constructor() {
    // Carga los valores del servidor mientras el formulario no tenga ediciones.
    effect(() => {
      const event = this.game.event();
      untracked(() => {
        if (event && this.form.pristine) {
          this.form.reset({
            name: event.name,
            initialBalanceBs: event.initialBalance / 100,
            minimumBetBs: event.minimumBet / 100,
          });
        }
      });
    });
  }

  protected async save(): Promise<void> {
    const v = this.form.getRawValue();
    const saved = await this.action.run(
      () =>
        this.api.updateEvent({
          name: v.name.trim(),
          initialBalance: bsToCents(v.initialBalanceBs),
          minimumBet: bsToCents(v.minimumBetBs),
        }),
      'Configuración guardada',
    );
    if (saved) {
      this.form.markAsPristine();
    }
  }

  protected finish(): void {
    if (confirm('¿Finalizar el evento? No se podrán crear más rondas ni apuestas.')) {
      void this.action.run(() => this.api.finishEvent(), 'Evento finalizado');
    }
  }
}
