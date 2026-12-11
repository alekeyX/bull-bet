// Genera src/environments/environment.ts a partir de variables de entorno.
//
//   SUPABASE_URL        URL del proyecto (https://xxxx.supabase.co)
//   SUPABASE_ANON_KEY   Clave pública: "anon" (JWT) o "publishable" (sb_publishable_...)
//   PUBLIC_APP_URL      (opcional) URL pública de la app para los enlaces/QR
//
// Lee un archivo .env local si existe. En el hosting (Vercel, Netlify...) se
// usan las variables configuradas en el panel. Nunca uses la clave service_role:
// este script se niega a continuar si la detecta.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const supabaseUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
const publicAppUrl = (process.env.PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '');

function fail(message) {
  console.error(`\n[bull-bets] ${message}\n`);
  process.exit(1);
}

function jwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

if (supabaseUrl && !/^https?:\/\/[^\s/]+$/.test(supabaseUrl)) {
  fail(`SUPABASE_URL no es válida: "${supabaseUrl}". Ejemplo: https://abcdefgh.supabase.co`);
}
if (supabaseAnonKey) {
  const role = jwtRole(supabaseAnonKey);
  if (supabaseAnonKey.startsWith('sb_secret_') || (role !== null && role !== 'anon')) {
    fail('La clave indicada es SECRETA (service_role / sb_secret_). Usa la clave pública "anon" o "publishable". ' +
      'Una clave secreta en el frontend daría control total de la base de datos a cualquiera.');
  }
}
if (publicAppUrl && !/^https?:\/\/\S+$/.test(publicAppUrl)) {
  fail(`PUBLIC_APP_URL no es válida: "${publicAppUrl}".`);
}

const configured = Boolean(supabaseUrl && supabaseAnonKey);
const target = join(root, 'src', 'environments', 'environment.ts');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(
  target,
  `// Archivo generado por scripts/generate-env.mjs. No lo edites ni lo subas al repositorio.
export const environment = {
  supabaseUrl: ${JSON.stringify(supabaseUrl)},
  supabaseAnonKey: ${JSON.stringify(supabaseAnonKey)},
  publicAppUrl: ${JSON.stringify(publicAppUrl)},
  demoMode: true,
} as const;
`,
  'utf8',
);

console.log(
  configured
    ? `[bull-bets] Entorno generado para ${supabaseUrl}`
    : '[bull-bets] Entorno generado SIN Supabase: la app mostrará las instrucciones de configuración.',
);
