/** Copia texto al portapapeles (con alternativa para contextos HTTP sin Clipboard API). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Se intenta la alternativa.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.body.removeChild(area);
  return copied;
}

/** Abre el menú nativo de compartir (WhatsApp, etc.) si existe. */
export async function shareLink(title: string, text: string, url: string): Promise<'shared' | 'unsupported' | 'cancelled'> {
  if (typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    await navigator.share({ title, text, url });
    return 'shared';
  } catch {
    return 'cancelled';
  }
}
