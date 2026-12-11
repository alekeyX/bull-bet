import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface AppConfig {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  /** URL pública para los enlaces de acceso. Vacía = origen actual. */
  readonly publicAppUrl: string;
  /** La v1 opera exclusivamente con créditos simulados. */
  readonly demoMode: true;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: (): AppConfig => ({ ...environment }),
});

export function isSupabaseConfigured(config: AppConfig): boolean {
  return config.supabaseUrl.length > 0 && config.supabaseAnonKey.length > 0;
}
