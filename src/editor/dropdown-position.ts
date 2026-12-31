// ============================================================================
// Dove si apre una tendina: sotto il pulsante che l'ha aperta, dentro lo schermo.
//
// Era una funzione privata di `toolbar.ts`, usata da sei tendine. La usano anche i
// puntini delle barre, quindi sta qui: una sola copia, e nessuno importa la barra.
// ============================================================================

/** Width used when the menu is not measured yet (offsetWidth 0). */
const FALLBACK_MENU_WIDTH = 240;

/** The menu's offsetWidth, with a fallback for an unmeasured menu. */
function menuWidthOf(menu: HTMLElement): number {
  return menu.offsetWidth || FALLBACK_MENU_WIDTH;
}

export function positionDropdown(trigger: HTMLElement, menu: HTMLElement | null): void {
  if (!menu || !trigger) return;
  const rect = trigger.getBoundingClientRect();
  const menuWidth = menuWidthOf(menu);
  const vw = window.innerWidth;

  let left = rect.left;
  if (left + menuWidth > vw) {
    left = rect.right - menuWidth;
  }
  if (left < 0) left = 4;

  menu.style.top = `${rect.bottom}px`;
  menu.style.left = `${left}px`;
}