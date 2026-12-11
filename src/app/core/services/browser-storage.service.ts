import { Injectable } from '@angular/core';

/** localStorage tolerante a navegadores en modo privado o con el almacenamiento bloqueado. */
@Injectable({ providedIn: 'root' })
export class BrowserStorageService {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Sin persistencia: la sesión dura lo que la pestaña.
    }
  }

  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nada que limpiar.
    }
  }
}
