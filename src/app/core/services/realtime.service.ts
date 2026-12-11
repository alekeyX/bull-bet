import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Subject } from 'rxjs';
import type { BetSignal, StateSignal } from '../models/game.models';
import { parseBetSignal, parseStateSignal } from './realtime-signals';
import { SupabaseService } from './supabase.service';

export type RealtimeStatus = 'connecting' | 'live' | 'offline';

/** Canal público donde la base de datos emite señales (realtime.send). */
const CHANNEL = 'bull-bets';

/**
 * Una única suscripción por pestaña. Los componentes NO se suscriben a
 * Realtime: lo hace LiveSyncService, que actualiza los servicios de estado.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly supabase = inject(SupabaseService);
  private channel: RealtimeChannel | null = null;

  private readonly statusState = signal<RealtimeStatus>('connecting');
  private readonly betSubject = new Subject<BetSignal>();
  private readonly stateSubject = new Subject<StateSignal>();
  private readonly reconnectedSubject = new Subject<void>();

  readonly status = this.statusState.asReadonly();
  readonly bets$ = this.betSubject.asObservable();
  readonly state$ = this.stateSubject.asObservable();
  /** Emite cada vez que el canal vuelve a estar en vivo (para resincronizar). */
  readonly reconnected$ = this.reconnectedSubject.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  connect(): void {
    if (this.channel || !this.supabase.configured) {
      return;
    }
    this.channel = this.supabase.client
      .channel(CHANNEL, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'bet' }, (message) => {
        const signal = parseBetSignal(message);
        if (signal) {
          this.betSubject.next(signal);
        }
      })
      .on('broadcast', { event: 'state' }, (message) => {
        const signal = parseStateSignal(message);
        if (signal) {
          this.stateSubject.next(signal);
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const recovered = this.statusState() === 'offline';
          this.statusState.set('live');
          if (recovered) {
            this.reconnectedSubject.next();
          }
        } else {
          // CHANNEL_ERROR / TIMED_OUT / CLOSED: el cliente reintenta solo.
          this.statusState.set('offline');
        }
      });
  }

  disconnect(): void {
    if (this.channel) {
      void this.supabase.client.removeChannel(this.channel);
      this.channel = null;
    }
    this.statusState.set('offline');
  }
}
