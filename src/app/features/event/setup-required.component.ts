import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IconComponent } from '../../shared/components/icon/icon.component';

/** Se muestra cuando la app se compiló sin SUPABASE_URL / SUPABASE_ANON_KEY. */
@Component({
  selector: 'app-setup-required',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <section class="card card-gold stack">
        <h1 class="row"><app-icon name="bull" [size]="36" /> <span class="gold-text">Bull Bets</span></h1>
        <p>La aplicación aún no está conectada a Supabase.</p>
        <ol class="stack-sm">
          <li>Copia <code>.env.example</code> como <code>.env</code>.</li>
          <li>Completa <code>SUPABASE_URL</code> y <code>SUPABASE_ANON_KEY</code> (clave pública).</li>
          <li>Vuelve a ejecutar <code>npm start</code> o <code>npm run build</code>.</li>
        </ol>
        <p class="hint">Consulta el README para crear la base de datos y el evento.</p>
      </section>
    </main>
  `,
})
export class SetupRequiredComponent {}
