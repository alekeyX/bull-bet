import type { Cents } from '../models/game.models';

const wholeFormatter = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const centsFormatter = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Convierte bolivianos (posiblemente con decimales) a centavos enteros. */
export function bsToCents(bolivianos: number): Cents {
  return Math.round(bolivianos * 100);
}

export function centsToBs(cents: Cents): number {
  return cents / 100;
}

/**
 * 10000 -> "Bs 100" · 3333 -> "Bs 33,33".
 * Con signed=true antepone "+" o "−" (para el libro de movimientos).
 */
export function formatBs(cents: Cents, signed = false): string {
  const absolute = Math.abs(cents);
  const formatter = absolute % 100 === 0 ? wholeFormatter : centsFormatter;
  const text = `Bs ${formatter.format(absolute / 100)}`;
  if (cents < 0) {
    return `−${text}`;
  }
  return signed && cents > 0 ? `+${text}` : text;
}
