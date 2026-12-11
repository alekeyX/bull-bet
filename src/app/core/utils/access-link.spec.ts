import type { AppConfig } from '../config/app-config';
import { buildAccessLink, buildRegistrationLink } from './access-link';

const config = (publicAppUrl: string): AppConfig => ({
  supabaseUrl: 'https://x.supabase.co',
  supabaseAnonKey: 'anon',
  publicAppUrl,
  demoMode: true,
});

describe('buildAccessLink', () => {
  it('pone el token en el fragmento (#) para que no llegue al servidor de hosting', () => {
    expect(buildAccessLink(config(''), 'abc123', 'https://bull.example.com/')).toBe('https://bull.example.com/entrar#abc123');
  });

  it('respeta la URL pública configurada y subcarpetas', () => {
    expect(buildAccessLink(config('https://fiesta.example.com/bull'), 't', 'http://192.168.1.5:4200/')).toBe(
      'https://fiesta.example.com/bull/entrar#t',
    );
  });
});

describe('buildRegistrationLink', () => {
  it('apunta a la página pública de registro', () => {
    expect(buildRegistrationLink(config(''), 'http://192.168.1.5:4200/')).toBe('http://192.168.1.5:4200/registro');
    expect(buildRegistrationLink(config('https://fiesta.example.com/bull'), 'http://x/')).toBe(
      'https://fiesta.example.com/bull/registro',
    );
  });
});
