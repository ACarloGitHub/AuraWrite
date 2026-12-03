// ============================================================================
// Dove si apre una tendina: sotto il pulsante che l'ha aperta, dentro lo schermo.
//
// Era una funzione privata di `toolbar.ts`, usata da sei tendine. La usano anche i
// puntini delle barre, quindi sta qui: una sola copia, e nessuno importa la barra.
// ============================================================================

export function positionDropdown(trigger: HTMLElement, menu: HTMLElement | null): void {
  if (!menu || !trigger) return;
  const rect = trigger.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || 240;
  const vw = window.innerWidth;

  let left = rect.left;
  if (left + menuWidth > vw) {
    left = rect.right - menuWidth;
  }
  if (left < 0) left = 4;

  menu.style.top = `${rect.bottom}px`;
  menu.style.left = `${left}px`;
}