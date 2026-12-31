/**
 * The one way a control says it is on.
 *
 * `aria-pressed` is the fact; the stylesheets and the menu entries read it. Before
 * this, the same fact was written three times — `aria-pressed`, `.active`,
 * `.toolbar__btn--active`/`.image-toolbar__btn--active` — so a control could look
 * on in one place and off in another (the menu could not tell, and some buttons
 * never said anything at all).
 *
 * No second copy: nothing writes a state class. A control that can be on gets its
 * `aria-pressed="false"` in the markup and this function flips it.
 */
const PRESSED_ATTRIBUTE = "aria-pressed";

export function setPressed(control: Element | null, on: boolean): void {
  control?.setAttribute(PRESSED_ATTRIBUTE, String(on));
}