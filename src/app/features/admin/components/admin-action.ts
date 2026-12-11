import { inject, signal } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { toAppError } from '../../../core/utils/app-error';

/**
 * Ejecuta acciones del organizador con indicador de "ocupado" y avisos.
 * Debe crearse en un contexto de inyección (campo de un componente).
 */
export function adminActionRunner() {
  const toasts = inject(ToastService);
  const busy = signal(false);

  async function run<T>(action: () => Promise<T>, successTitle?: string, successMessage?: string): Promise<T | null> {
    if (busy()) {
      return null;
    }
    busy.set(true);
    try {
      const result = await action();
      if (successTitle) {
        toasts.show('success', successTitle, successMessage);
      }
      return result;
    } catch (error) {
      toasts.show('error', 'No se pudo completar', toAppError(error).message);
      return null;
    } finally {
      busy.set(false);
    }
  }

  return { busy: busy.asReadonly(), run };
}
