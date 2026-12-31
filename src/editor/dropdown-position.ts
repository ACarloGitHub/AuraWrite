// ============================================================================
// Dove si apre una tendina: sotto il pulsante che l'ha aperta, dentro lo schermo.
//
// Era una funzione privata di `toolbar.ts`, usata da sei tendine. La usano anche i
// puntini delle barre, quindi sta qui: una sola copia, e nessuno importa la barra.
// ============================================================================

/** Width used when the menu is not measured yet (offsetWidth 0). */
const FALLBACK_MENU_WIDTH = 240;

/** Far left edge a dropdown may reach. */
const EDGE_MARGIN = 4;

/** The menu's offsetWidth, with a fallback for an unmeasured menu. */
function menuWidthOf(menu: HTMLElement): number {
  return menu.offsetWidth || FALLBACK_MENU_WIDTH;
}

/** The menu's left edge: aligned with the trigger, flipped at the right edge, clamped on the left. */
function dropdownLeft(rect: DOMRect, menuWidth: number, viewportWidth: number): number {
  let left = rect.left;
  if (left + menuWidth > viewportWidth) {
    left = rect.right - menuWidth;
  }
  if (left < 0) left = EDGE_MARGIN;
  return left;
}

export function positionDropdown(trigger: HTMLElement, menu: HTMLElement | null): void {
  if (!menu || !trigger) return;
  const rect = trigger.getBoundingClientRect();
  const left = dropdownLeft(rect, menuWidthOf(menu), window.innerWidth);

  menu.style.top = `${rect.bottom}px`;
  menu.style.left = `${left}px`;
}