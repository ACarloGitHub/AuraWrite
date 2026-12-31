// ============================================================================
// Element depth — the one number the text sits at, and the two sides of it.
//
// The text has a fixed depth high above the ordinary element levels: the stack
// has room below (behind the words) and above (in front of them), and no element
// ever lands exactly on it. Kept in its own module because the bar's category
// table and the free-layout engine both need it, and neither should depend on
// the other.
// ============================================================================

/** The text's fixed depth; the free-layout allocator never hands it out. */
export const TEXT_Z = 1000;

/** The stored depth of an overlapping element behind the words. */
const BEHIND_TEXT_Z = TEXT_Z - 1;

/** The stored depth of an overlapping element in front of the words. */
const FRONT_TEXT_Z = TEXT_Z + 1;

/** The stored depth that puts an overlapping element in front of, or behind, the words. */
export function overlapDepth(behind: boolean): number {
  return behind ? BEHIND_TEXT_Z : FRONT_TEXT_Z;
}