// ============================================================================
// Element decoration — how far frame and shadow reach BEYOND the element's own
// box, per axis. The text that wraps around an element must keep clear of the
// frame and the shadow too, not just the photo (contract T1.4).
//
// Pure calculation, one place. Used by the page calculator, by the on-screen
// float margins and by the print sheets, so the three cannot disagree about
// how much room the decorations claim.
// ============================================================================

import { bearingToOffset, normalizeImageStyle, type ImageStyleAttrs } from "./image-style";
import { elementTypeByName, type ElementType } from "./element-types";

export interface DecorationExtent {
  /** Extra horizontal room needed, in px (one side). */
  x: number;
  /** Extra vertical room needed, in px (one side). */
  y: number;
}

const ZERO: DecorationExtent = { x: 0, y: 0 };

/** The border width that shows: positive and not style "none". */
function effectiveBorderWidth(style: ImageStyleAttrs): number {
  return style.borderWidth > 0 && style.borderStyle !== "none" ? style.borderWidth : 0;
}

/** The frame room: the border for outline frames, none for inside borders. */
function frameWidth(type: ElementType, borderWidth: number): number {
  return type.frameInside ? 0 : borderWidth;
}

/**
 * The room the drop shadow claims on each axis. `spread` is the effective
 * border (matches computeImageBoxShadow).
 */
function shadowExtent(style: ImageStyleAttrs, spread: number): DecorationExtent {
  const { dx, dy } = bearingToOffset((style.shadowAngle + 180) % 360, style.shadowDistance);
  return {
    x: Math.abs(dx) + style.shadowBlur / 2 + spread,
    y: Math.abs(dy) + style.shadowBlur / 2 + spread,
  };
}

/**
 * Extent of frame + shadow beyond the element box.
 *
 * Frame is drawn as an `outline` around the whole unit (photo + caption), so it
 * reaches `borderWidth` outward on every side. The shadow is cast from the
 * frame's outer edge (its spread already includes the frame width, see
 * image-style) toward the side opposite the light: horizontally by `|dx|`, plus
 * half the blur.
 *
 * U3: the box joins in too, but only for its SHADOW: the image/figure frame is
 * an `outline` drawn OUTSIDE the unit, while the box's border is a normal
 * border inside its own width, so the box's border claims no extra room.
 */
export function elementDecorationExtent(
  attrs: Record<string, unknown> | undefined,
  typeName: string | undefined,
): DecorationExtent {
  const type = elementTypeByName(typeName);
  if (!type) return ZERO;
  const s = normalizeImageStyle(attrs ?? {});
  const borderWidth = effectiveBorderWidth(s);
  // The table says where the frame sits: outside the element (photo, figure:
  // an outline that claims room) or inside its own box (the box border).
  const frame = frameWidth(type, borderWidth);
  if (!s.shadowEnabled) return { x: frame, y: frame };
  const shadow = shadowExtent(s, borderWidth);
  return { x: frame + shadow.x, y: frame + shadow.y };
}
