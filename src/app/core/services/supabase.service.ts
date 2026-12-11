import { Injectable, inject } from '@angular/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG, isSupabaseConfigured } from '../config/app-config';
import { appError, toAppError } from '../utils/app-error';

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Único punto de contacto con Supabase. Solo usa la clave PÚBLICA (anon /
 * publishable): toda la lógica sensible vive en funciones RPC del servidor.
 */
@Injectable({ providedIn: 'root' })
export class SupabaseService {
  private readonly config = inject(APP_CONFIG);
  private instance: SupabaseClient | null = null;

  readonly configured = isSupabaseConfigured(this.config);

  get client(): SupabaseClient {
    if (!this.configured) {
      throw appError('NOT_CONFIGURED');
    }
    this.instance ??= createClient(this.config.supabaseUrl, this.config.supabaseAnonKey, {
      // Bull Bets no usa Supabase Auth: el acceso es por token personal.
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return this.instance;
  }

  /** Llama a una función RPC y devuelve su resultado tipado o lanza AppError. */
  async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    try {
      const query = this.client.rpc(fn, args);
      const { data, error } = await (typeof AbortSignal.timeout === 'function'
        ? query.abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
        : query);
      if (error) {
        throw toAppError(error);
      }
      return data as T;
    } catch (error) {
      throw toAppError(error);
    }
  }
}
