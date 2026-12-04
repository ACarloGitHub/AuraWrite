// ============================================================================
// Paragraph categories — the ONE descriptor of the Paragraph row.
//
// The paragraph is not a selected object: its row lives under the main bar and
// the real fields stay in that row. This module only says which control ids
// belong to which category and gives a placeholder sign for each. The DOM work
// lives in `paragraph-category-bar.ts`.
//
// The signs are placeholders, like the object categories: the final drawings
// come after every bar has its categories.
// ============================================================================

import type { CategorySpec } from "./element-category-table";

const SPACING_SIGN =
  '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>' +
  '<path d="M12 2v3"/><path d="M10.5 3.5 12 2l1.5 1.5"/>' +
  '<path d="M12 22v-3"/><path d="M10.5 20.5 12 22l1.5-1.5"/>';
const INDENTS_SIGN =
  '<path d="M4 6h16"/><path d="M4 12h11"/><path d="M4 18h16"/>' +
  '<path d="M15 10l-3 2 3 2"/>';
const DROP_CAP_SIGN =
  '<rect x="4" y="4" width="7" height="16"/><path d="M15 7h5"/>' +
  '<path d="M15 12h5"/><path d="M15 17h5"/>';

export const PARAGRAPH_CATEGORIES: readonly CategorySpec[] = [
  {
    id: "spacing",
    label: "Spacing",
    sign: SPACING_SIGN,
    controls: ["sel-line-height", "inp-space-before", "inp-space-after"],
  },
  {
    id: "indents",
    label: "Indents",
    sign: INDENTS_SIGN,
    controls: ["inp-indent-left", "inp-indent-right", "inp-indent-first"],
  },
  {
    id: "drop-cap",
    label: "Drop cap",
    sign: DROP_CAP_SIGN,
    controls: ["sel-drop-cap", "inp-drop-cap-gap"],
  },
];