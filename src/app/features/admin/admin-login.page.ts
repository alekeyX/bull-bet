import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AdminSessionService } from '../../core/services/admin-session.service';
import { toAppError } from '../../core/utils/app-error';
import { IconComponent } from '../../shared/components/icon/icon.component';

@Component({
  selector: 'app-admin-login-page',
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <form class="card card-gold stack login" [formGroup]="form" (ngSubmit)="submit()">
        <h1 class="row"><app-icon name="lock" [size]="30" /> <span class="gold-text">Organizador</span></h1>
        <p class="muted">Ingresa la contraseña de administración del evento.</p>
        <label class="field">
          <span>Contraseña</span>
          <input class="input" type="password" formControlName="password" autocomplete="current-password" />
        </label>
        @if (error(); as message) { <p class="error-text" role="alert">{{ message }}</p> }
        <button type="submit" class="btn btn-gold btn-block" [disabled]="form.invalid || busy()">
          {{ busy() ? 'Verificando…' : 'Entrar al panel' }}
        </button>
        <a routerLink="/" class="btn btn-ghost btn-block">Volver</a>
      </form>
    </section>
  `,
  styles: `.login { max-width: 420px; margin: 0 auto; width: 100%; }`,
})
export class AdminLoginPage {
  private readonly session = inject(AdminSessionService);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    password: ['', [Validators.required, Validators.minLength(10)]],
  });

  async submit(): Promise<void> {
    if (this.form.invalid || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.session.login(this.form.controls.password.value);
      await this.router.navigateByUrl('/admin');
    } catch (error) {
      this.error.set(toAppError(error).message);
      this.form.controls.password.reset();
    } finally {
      this.busy.set(false);
    }
  }
}
