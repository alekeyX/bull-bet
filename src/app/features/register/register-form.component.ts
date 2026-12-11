import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { ToastService } from '../../core/services/toast.service';
import { toAppError } from '../../core/utils/app-error';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { BsPipe } from '../../shared/pipes/bs.pipe';

/**
 * Registro propio con el nombre. Al confirmarse, el token personal queda
 * guardado en este dispositivo y la persona ya puede apostar.
 */
@Component({
  selector: 'app-register-form',
  imports: [ReactiveFormsModule, IconComponent, BsPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let event = game.event();
    @if (event && event.status === 'FINISHED') {
      <p class="muted center">El evento ya finalizó: no se admiten más registros.</p>
    } @else if (event && !event.registrationOpen) {
      <div class="closed">
        <app-icon name="lock" [size]="20" />
        <p>El registro está cerrado. Pide al organizador que te añada: te dará tu QR personal.</p>
      </div>
    } @else {
      <form class="stack-sm" [formGroup]="form" (ngSubmit)="submit()">
        <label class="field">
          <span>¿Cómo te llamas?</span>
          <input class="input input-name" formControlName="name" placeholder="Tu nombre o apodo"
                 maxlength="40" autocomplete="nickname" enterkeyhint="go" (input)="error.set(null)" />
        </label>
        @if (error(); as message) {
          <p class="error-text" role="alert">{{ message }}</p>
        }
        <button type="submit" class="btn btn-gold btn-lg btn-block" [disabled]="!canSubmit()">
          @if (submitting()) { Registrando… } @else { <app-icon name="hat" /> Registrarme }
        </button>
        <p class="hint">
          Recibes {{ (event?.initialBalance ?? 0) | bs }} en créditos DEMO (sin valor real). Tu acceso queda guardado en este celular.
          ¿Ya te registraste en otro celular? No te registres de nuevo: abre ahí «Mi acceso» (al pie del Inicio) o pide al organizador tu QR.
        </p>
      </form>
    }
  `,
  styles: `
    .input-name { font-size: 1.2rem; font-weight: 700; }
    .closed { display: flex; gap: 10px; align-items: flex-start; color: var(--warning); }
    .closed p { margin: 0; }
    .closed app-icon { flex: none; margin-top: 2px; }
  `,
})
export class RegisterFormComponent {
  protected readonly game = inject(GameStateService);
  private readonly player = inject(PlayerSessionService);
  private readonly toasts = inject(ToastService);

  /** Se emite con el nombre registrado. */
  readonly registered = output<string>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(40), Validators.pattern(/\S/)]],
  });
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly status = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  protected readonly canSubmit = computed(() => this.status() === 'VALID' && !this.submitting());

  protected async submit(): Promise<void> {
    const name = this.form.controls.name.value.trim();
    if (!name || this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    try {
      const created = await this.player.register(name);
      this.toasts.show('success', `¡Hola, ${created.name}!`, 'Ya tienes tus créditos DEMO. Guarda tu acceso en «Mi acceso», al pie del Inicio.');
      this.form.reset();
      this.registered.emit(created.name);
    } catch (error) {
      this.error.set(toAppError(error).message);
    } finally {
      this.submitting.set(false);
    }
  }
}
