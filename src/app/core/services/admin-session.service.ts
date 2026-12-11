import { Injectable, computed, inject, signal } from '@angular/core';
import type { AdminLoginResult } from '../models/game.models';
import { appError } from '../utils/app-error';
import { BrowserStorageService } from './browser-storage.service';
import { SupabaseService } from './supabase.service';

const SESSION_KEY = 'bull-bets.admin-session';

interface StoredSession {
  readonly token: string;
  readonly expiresAt: string;
}

function readSession(raw: string | null): StoredSession | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' && parsed !== null &&
      typeof (parsed as StoredSession).token === 'string' &&
      typeof (parsed as StoredSession).expiresAt === 'string' &&
      Date.parse((parsed as StoredSession).expiresAt) > Date.now()
    ) {
      return parsed as StoredSession;
    }
  } catch {
    // Sesión corrupta: se descarta.
  }
  return null;
}

/** Sesión del organizador: token temporal emitido por el servidor tras la contraseña. */
@Injectable({ providedIn: 'root' })
export class AdminSessionService {
  private readonly supabase = inject(SupabaseService);
  private readonly storage = inject(BrowserStorageService);
  private readonly session = signal<StoredSession | null>(readSession(this.storage.get(SESSION_KEY)));

  readonly isAdmin = computed(() => this.session() !== null);
  readonly token = computed(() => this.session()?.token ?? null);

  async login(password: string): Promise<void> {
    const result = await this.supabase.rpc<AdminLoginResult>('admin_login', { p_password: password });
    if (!result.ok || !result.token || !result.expiresAt) {
      throw appError(result.error ?? 'INVALID_CREDENTIALS');
    }
    const session: StoredSession = { token: result.token, expiresAt: result.expiresAt };
    this.storage.set(SESSION_KEY, JSON.stringify(session));
    this.session.set(session);
  }

  async logout(): Promise<void> {
    const token = this.token();
    this.clear();
    if (token) {
      await this.supabase.rpc<void>('admin_logout', { p_admin_token: token }).catch(() => undefined);
    }
  }

  clear(): void {
    this.storage.remove(SESSION_KEY);
    this.session.set(null);
  }
}
