import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { APP_CONFIG } from '../../../core/config/app-config';
import type { AdminPlayer, PlayerAccess } from '../../../core/models/game.models';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { buildAccessLink, buildRegistrationLink } from '../../../core/utils/access-link';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { BsPipe } from '../../../shared/pipes/bs.pipe';
import { adminActionRunner } from './admin-action';
import { PlayerAccessDialogComponent } from './player-access-dialog.component';
import { RegistrationQrDialogComponent } from './registration-qr-dialog.component';

@Component({
  selector: 'app-players-admin',
  imports: [ReactiveFormsModule, IconComponent, BsPipe, PlayerAccessDialogComponent, RegistrationQrDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <section class="card stack-sm registration" [class.is-open]="registrationOpen()">
        <div class="row-between">
          <h3 class="card-title"><app-icon name="hat" /> Registro propio</h3>
          <span class="badge" [class.badge-open]="registrationOpen()">{{ registrationOpen() ? 'Abierto' : 'Cerrado' }}</span>
        </div>
        @if (registrationOpen()) {
          <p class="muted">Cualquiera que abra la app puede registrarse escribiendo su nombre, y recién entonces apostar.</p>
        } @else {
          <p class="muted">Nadie puede registrarse solo. Puedes seguir añadiendo participantes aquí abajo.</p>
        }
        <div class="grid-2">
          <button type="button" class="btn" (click)="showRegistrationQr.set(true)"><app-icon name="qr" [size]="18" /> Mostrar QR</button>
          <button type="button" class="btn" [class.btn-danger]="registrationOpen()" [disabled]="action.busy()" (click)="toggleRegistration()">
            {{ registrationOpen() ? 'Cerrar registro' : 'Abrir registro' }}
          </button>
        </div>
        <p class="hint">Muestra el QR en la TV al empezar. Ciérralo cuando ya estén todos, para que nadie se sume a mitad de la noche ni cree cuentas repetidas.</p>
      </section>

      <form class="card stack-sm" [formGroup]="form" (ngSubmit)="create()">
        <h3 class="card-title"><app-icon name="plus" /> Nuevo participante</h3>
        <div class="inline-form">
          <input class="input" formControlName="name" placeholder="Nombre o apodo" maxlength="40" autocomplete="off" />
          <button type="submit" class="btn btn-gold" [disabled]="form.invalid || action.busy()">Añadir</button>
        </div>
        <p class="hint">Recibe el saldo inicial en créditos DEMO y un QR personal para entrar desde su celular.</p>
      </form>

      <section class="card">
        <h3 class="card-title"><app-icon name="users" /> Participantes ({{ activeCount() }})</h3>
        @if (!api.overview()) {
          <p class="muted">Cargando…</p>
        }
        <ul class="players">
          @for (p of players(); track p.id) {
            <li [class.inactive]="!p.isActive">
              <div class="who">
                <strong>{{ p.name }}</strong>
                <span class="num muted">{{ p.balance | bs }}</span>
                @if (!p.isActive) { <span class="badge">Desactivado</span> }
              </div>
              <div class="tools">
                <button type="button" class="icon-btn" title="Nuevo QR de acceso" [disabled]="action.busy()" (click)="regenerate(p)">
                  <app-icon name="qr" />
                </button>
                <button type="button" class="icon-btn" title="Cambiar nombre" [disabled]="action.busy()" (click)="rename(p)">
                  <app-icon name="edit" />
                </button>
                <button type="button" class="icon-btn" [title]="p.isActive ? 'Desactivar' : 'Reactivar'" [disabled]="action.busy()" (click)="toggle(p)">
                  <app-icon [name]="p.isActive ? 'trash' : 'refresh'" />
                </button>
              </div>
            </li>
          } @empty {
            @if (api.overview()) { <li class="muted">Todavía no hay participantes.</li> }
          }
        </ul>
        <p class="hint">Desactivar no borra nada: el participante ya no puede entrar ni apostar y sale del ranking. Sus movimientos se conservan.</p>
      </section>
    </div>

    @if (access(); as a) {
      <app-player-access-dialog [name]="a.player.name" [link]="linkFor(a)" (closed)="access.set(null)" />
    }
    @if (showRegistrationQr()) {
      <app-registration-qr-dialog [link]="registrationLink()" (closed)="showRegistrationQr.set(false)" />
    }
  `,
  styles: `
    .inline-form { display: flex; gap: 8px; }
    .inline-form .input { flex: 1; min-width: 0; }
    .players { list-style: none; margin: 0 0 10px; padding: 0; display: grid; gap: 8px; }
    .players li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 12px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-soft); }
    .players li.inactive { opacity: 0.55; }
    .who { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
    .tools { display: flex; gap: 4px; }
    .registration p { margin: 0; }
    .badge-open { color: var(--success); border-color: rgba(124, 196, 127, 0.5); }
  `,
})
export class PlayersAdminComponent {
  protected readonly api = inject(AdminApiService);
  private readonly config = inject(APP_CONFIG);
  private readonly document = inject(DOCUMENT);
  protected readonly action = adminActionRunner();
  protected readonly access = signal<PlayerAccess | null>(null);
  private readonly game = inject(GameStateService);
  protected readonly registrationOpen = computed(() => this.game.event()?.registrationOpen ?? false);
  protected readonly showRegistrationQr = signal(false);
  protected readonly registrationLink = computed(() => buildRegistrationLink(this.config, this.document.baseURI));

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(40), Validators.pattern(/\S/)]],
  });
  protected readonly players = computed(() => this.api.overview()?.players ?? []);
  protected readonly activeCount = computed(() => this.players().filter((p) => p.isActive).length);

  protected linkFor(access: PlayerAccess): string {
    return buildAccessLink(this.config, access.token, this.document.baseURI);
  }

  protected async create(): Promise<void> {
    const name = this.form.controls.name.value.trim();
    const created = await this.action.run(() => this.api.createPlayer(name), `Participante añadido: ${name}`);
    if (created) {
      this.form.reset();
      this.access.set(created);
    }
  }

  protected toggleRegistration(): void {
    const open = !this.registrationOpen();
    const question = open
      ? '¿Abrir el registro? Cualquiera con el enlace de la app podrá registrarse con su nombre.'
      : '¿Cerrar el registro? Nadie más podrá registrarse solo; tú podrás seguir añadiendo participantes.';
    if (confirm(question)) {
      void this.action.run(() => this.api.setRegistrationOpen(open), open ? 'Registro abierto' : 'Registro cerrado');
    }
  }

  protected async regenerate(player: AdminPlayer): Promise<void> {
    if (!confirm(`¿Generar un nuevo QR para ${player.name}? El enlace anterior dejará de funcionar.`)) {
      return;
    }
    const access = await this.action.run(() => this.api.regeneratePlayerAccess(player.id));
    if (access) {
      this.access.set(access);
    }
  }

  protected rename(player: AdminPlayer): void {
    const name = prompt('Nuevo nombre:', player.name)?.trim();
    if (name && name !== player.name) {
      void this.action.run(() => this.api.renamePlayer(player.id, name), 'Nombre actualizado');
    }
  }

  protected toggle(player: AdminPlayer): void {
    const verb = player.isActive ? 'desactivar' : 'reactivar';
    if (confirm(`¿Seguro que quieres ${verb} a ${player.name}?`)) {
      void this.action.run(() => this.api.setPlayerActive(player.id, !player.isActive), `Participante ${verb === 'desactivar' ? 'desactivado' : 'reactivado'}`);
    }
  }
}
