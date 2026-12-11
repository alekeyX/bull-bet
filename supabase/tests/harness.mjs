// Arnés de pruebas de base de datos: PostgreSQL real (PGlite/WASM) con un
// entorno que imita a Supabase (roles anon/authenticated, privilegios por
// defecto, esquema extensions y realtime.send).
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');

const SUPABASE_STUB = `
  create schema if not exists extensions;
  create extension if not exists pgcrypto with schema extensions;
  create extension if not exists btree_gist with schema extensions;

  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema extensions to anon, authenticated, service_role;

  -- Supabase concede por defecto todos los privilegios a los roles de la API
  -- sobre lo que se crea en "public". Las migraciones deben revocarlos.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

  -- Realtime (Broadcast desde la base de datos).
  create schema realtime;
  create table realtime.test_messages (
    id bigint generated always as identity primary key,
    topic text not null,
    event text not null,
    payload jsonb not null,
    private boolean not null
  );
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
  returns void language sql as $$
    insert into realtime.test_messages (topic, event, payload, private) values (topic, event, payload, private);
  $$;
`;

export async function createDatabase() {
  const db = new PGlite({ extensions: { pgcrypto, btree_gist } });
  await db.exec(SUPABASE_STUB);

  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(join(migrationsDir, file), 'utf8');
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(`Error aplicando ${file}: ${error.message}`, { cause: error });
    }
  }
  return { db, migrations: files };
}

/** Ejecuta SQL con el rol indicado (por defecto anon), como haría PostgREST. */
export async function runAs(db, role, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}

/** Llama a una RPC pública como el rol anon, con argumentos con nombre. */
export async function rpc(db, fn, args = {}) {
  const names = Object.keys(args);
  const placeholders = names.map((name, i) => `${name} => $${i + 1}`).join(', ');
  const result = await runAs(db, 'anon', `select public.${fn}(${placeholders}) as result`, Object.values(args));
  return result.rows[0]?.result ?? null;
}

/** Devuelve el código de error de negocio (message) de una RPC que falla. */
export async function rpcError(db, fn, args = {}) {
  try {
    await rpc(db, fn, args);
  } catch (error) {
    return error.message;
  }
  throw new Error(`Se esperaba que ${fn} fallara`);
}

export async function sqlError(db, sql, params = [], role = null) {
  try {
    if (role) {
      await runAs(db, role, sql, params);
    } else {
      await db.query(sql, params);
    }
  } catch (error) {
    return error.message;
  }
  throw new Error(`Se esperaba un error en: ${sql}`);
}
