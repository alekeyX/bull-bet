import type { AppConfig } from '../config/app-config';

/**
 * Enlace personal de acceso: <app>/entrar#<token>.
 * El token va en el fragmento (#), que el navegador no envía al hosting.
 */
export function buildAccessLink(config: AppConfig, token: string, baseUri: string): string {
  return `${new URL('entrar', appBase(config, baseUri)).href}#${token}`;
}

/** Enlace público para registrarse: <app>/registro. No contiene ningún secreto. */
export function buildRegistrationLink(config: AppConfig, baseUri: string): string {
  return new URL('registro', appBase(config, baseUri)).href;
}

function appBase(config: AppConfig, baseUri: string): string {
  return config.publicAppUrl ? `${config.publicAppUrl}/` : baseUri;
}
