// ============================================================================
// Figure node view — Phase 1 (G3, refactor 2026-08-29). Dedicated view manager
// owning the figure DOM, same ownership model as ImageNodeView / StyledBoxNodeView:
//   - idempotent cached style writes (no spurious DOM churn);
//   - ignoreMutation shield for our own attribute changes;
//   - the photo is an <img> built from the node ATTRS (NOT a PM child), and the
//     caption is editable content inside <figcaption> (contentDOM).
//
// Anti-deformation rules (spec G3 — piano-rifacimento-caption §9):
//   FIX 1 — the figure is NEVER re-probed/self-healed: an inserted photo
//           already carries explicit width/height, and re-deriving the ratio
//           from the asset probe is what made circles become ellipses.
//   FIX 2 — height stays "auto" while the aspect is locked (default): the
//           browser preserves the intrinsic ratio. Explicit height is applied
//           only when the aspect is unlocked (user's explicit choice).
// The CSS exemption for the container ("element not to reduce") lives in
// styles.css (.ProseMirror .aw-figure img).
// ============================================================================

import { Node as PMNode } from "prosemirror-model";
import { NodeView, EditorView, type ViewMutationRecord } from "prosemirror-view";
import { resolveImageSrc } from "./image-uploader";
import {
  applyCaptionStripStyle,
  applyFrameAndShadow,
  applyWrapMarker,
  selectNodeAt,
  setStyleCached,
  transformStyleOf,
} from "./element-view";
import {
  createCornerHandles,
  createRotateHandle,
  isCornerHandle,
  isRotateHandle,
  startCornerResize,
  startRotateDrag,
  type Corner,
} from "./element-handles";
import { setNodeAttrs } from "./element-commands";
import { isWrapping, parseTextCondition } from "./element-condition";
import { floatGapPx } from "./text-obstacles";

const FIGURE_NODE = "figure";

function setAttrIfChanged(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function setOrRemoveAttr(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    if (value) el.setAttribute(name, value);
    else el.removeAttribute(name);
  }
}

function captionGapOf(attrs: Record<string, unknown>): number {
  const rawGap = Number(attrs.captionGap);
  return isFinite(rawGap) ? Math.max(0, Math.min(120, rawGap)) : 0;
}

function floatGapStyleOf(attrs: Record<string, unknown>, align: string): string | null {
  const floating =
    !attrs.free && isWrapping(parseTextCondition(attrs.wrap)) && (align === "left" || align === "right");
  return floating ? `${floatGapPx(attrs, "figure")}px` : null;
}

function imageSizeStyles(attrs: Record<string, unknown>): { width: string | null; height: string | null } {
  const w = attrs.width as number | null;
  const h = attrs.height as number | null;
  const locked = attrs.aspectLocked !== false;
  return {
    width: w ? `${w}px` : null,
    height: locked ? null : h ? `${h}px` : null,
  };
}

function isOwnHandle(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (isCornerHandle(target) || isRotateHandle(target));
}

// The figure keyboard guard is the shared one (element-view.ts); editor.ts
// registers `createAtomicElementGuardPlugin("figure")`.

export class FigureNodeView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private img: HTMLImageElement;
  private handles: HTMLElement[] = [];
  private rotateHandle: HTMLElement | null = null;
  private aspect = 1;
  /** The raw src attr; the DOM <img> src may be the resolved asset URL. */
  private rawSrc = "";
  /** Last-applied inline style values on the figure wrapper (idempotent). */
  private applied: Record<string, string | undefined> = {};
  /** Last-applied inline style values on the inner <img> (idempotent). */
  private appliedImg: Record<string, string | undefined> = {};

  constructor(
    node: PMNode,
    private view: EditorView,
    private getPos: () => number | undefined
  ) {
    this.dom = document.createElement("figure");
    this.dom.className = "aw-figure";
    this.dom.setAttribute("data-aw-figure", "");

    this.img = document.createElement("img");
    this.img.draggable = false;
    this.img.alt = (node.attrs.alt as string) || "";
    this.img.title = (node.attrs.title as string) || "";
    this.applySize(node.attrs as Record<string, unknown>);
    this.rawSrc = (node.attrs.src as string) || "";
    this.img.setAttribute("src", this.rawSrc);
    this.dom.appendChild(this.img);

    this.contentDOM = document.createElement("figcaption");
    this.contentDOM.className = "aw-figure__caption";
    this.dom.appendChild(this.contentDOM);

    this.syncAttrs(node.attrs as Record<string, unknown>);
    this.createHandles();
    this.createRotateHandle();
    this.bindEvents();

    // Resolve the asset URL asynchronously (like ImageNodeView) so the photo
    // shows once the internal path is translated. NO dimension probing here:
    // the figure is never re-sized (FIX 1).
    this.resolveSrc();
  }

  /** Resolve the internal asset path to a displayable URL (cached by rawSrc). */
  private resolveSrc(): void {
    const rawSrc = this.rawSrc;
    if (!rawSrc) return;
    void resolveImageSrc(rawSrc).then((resolved) => {
      if (resolved && this.rawSrc === rawSrc && this.img.getAttribute("src") === rawSrc) {
        this.img.setAttribute("src", resolved);
      }
    });
  }

  private syncImageLabels(attrs: Record<string, unknown>): void {
    if (this.img.alt !== (attrs.alt as string)) this.img.alt = (attrs.alt as string) || "";
    if (this.img.title !== (attrs.title as string)) this.img.title = (attrs.title as string) || "";
  }

  private syncSrc(attrs: Record<string, unknown>): void {
    const newSrc = (attrs.src as string) || "";
    if (newSrc !== this.rawSrc) {
      this.rawSrc = newSrc;
      this.img.setAttribute("src", newSrc);
      this.resolveSrc();
    }
  }

  /** Mirror node attrs onto the DOM (cached idempotent writes). */
  private syncAttrs(attrs: Record<string, unknown>): void {
    const align = (attrs.align as string) || "center";
    setAttrIfChanged(this.dom, "data-align", align);
    applyWrapMarker(this.dom, attrs);

    const layout = String(attrs.captionLayout ?? "below");
    setAttrIfChanged(this.dom, "data-caption-layout", layout);

    const gap = captionGapOf(attrs);
    setAttrIfChanged(this.dom, "data-caption-gap", String(gap));
    setStyleCached(this.applied, this.dom, "--aw-figure-gap", `${gap}px`);

    const bg = String(attrs.captionBg ?? "");
    setOrRemoveAttr(this.dom, "data-caption-bg", bg);

    this.applyCaptionStyle(attrs);

    this.applyTransform(attrs);
    this.applyStyle(attrs);

    this.syncImageLabels(attrs);
    this.syncSrc(attrs);
    this.applySize(attrs);
  }

  /** Rotation + flips transform the whole figure unit. */
  private applyTransform(attrs: Record<string, unknown>): void {
    setStyleCached(this.applied, this.dom, "transform", transformStyleOf(attrs));
  }

  /** Frame + shadow wrap the WHOLE figure (photo + caption), one shared rule. */
  private applyStyle(attrs: Record<string, unknown>): void {
    applyFrameAndShadow(this.applied, this.dom, this.appliedImg, this.img, attrs);
    // T1.4: when the figure floats in the flow, the air it keeps from the text
    // must include the frame and the shadow.
    const align = String(attrs.align ?? "center");
    setStyleCached(this.applied, this.dom, "--aw-float-gap", floatGapStyleOf(attrs, align));
  }

  /** Caption look: background fills the strip, vertical whitespace via padding. */
  private applyCaptionStyle(attrs: Record<string, unknown>): void {
    applyCaptionStripStyle(this.contentDOM, attrs);
  }

  /**
   * FIX 2: explicit width always; explicit height ONLY when the aspect is
   * unlocked. While locked (default) the browser keeps the intrinsic ratio,
   * so the photo can never become an ellipse.
   */
  private applySize(attrs: Record<string, unknown>): void {
    const styles = imageSizeStyles(attrs);
    setStyleCached(this.appliedImg, this.img, "width", styles.width);
    setStyleCached(this.appliedImg, this.img, "height", styles.height);
  }

  private createHandles(): void {
    // U7.3: the corners and their gesture live in `element-handles.ts`, shared
    // with the image - one rule for how a corner follows the hand.
    this.handles = createCornerHandles(this.dom, (e, corner) =>
      this.onHandleMouseDown(e, corner)
    );
  }

  private createRotateHandle(): void {
    // U7: one gesture for every element that turns (see `element-handles.ts`).
    this.rotateHandle = createRotateHandle(this.dom, (e) =>
      startRotateDrag(this.view, this.getPos, this.dom, e)
    );
  }

  private bindEvents(): void {
    this.dom.addEventListener("mousedown", (e: MouseEvent) => this.onDomMouseDown(e));
  }

  private onDomMouseDown(e: MouseEvent): void {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (isOwnHandle(target)) return;
    // Click on the photo (not the caption text) selects the figure as a unit.
    if (target === this.img) {
      e.preventDefault();
      this.selectNodeInEditor();
      // F3: moving from the photo drags the whole figure out of the flow;
      // the caption stays normal text, exactly as the contract wants (§2.6).
      void import("./free-drag").then((m) =>
        m.startFreeDrag(this.view, this.getPos, this.dom, e),
      );
    }
  }

  /** PM must not process the parts we manage ourselves. */
  stopEvent(e: Event): boolean {
    return isOwnHandle(e.target);
  }

  private selectNodeInEditor(): void {
    const pos = this.getPos();
    if (pos == null) return;
    selectNodeAt(this.view, pos, FIGURE_NODE);
  }

  private onHandleMouseDown(e: MouseEvent, corner: Corner): void {
    startCornerResize({
      view: this.view,
      getPos: this.getPos,
      event: e,
      corner,
      startWidth: this.img.clientWidth,
      startHeight: this.img.clientHeight,
      naturalRatio: this.aspect,
      paint: (width, height) => this.paintImageSize(width, height),
      commit: (width, height) => void this.persistSize(width, height),
    });
  }

  private paintImageSize(width: number, height: number): void {
    this.img.style.width = `${width}px`;
    this.img.style.height = `${height}px`;
  }

  private async persistSize(width: number, height: number): Promise<void> {
    const pos = this.getPos();
    if (pos == null) return;
    const node = this.view.state.doc.nodeAt(pos);
    if (!node) return;
    setNodeAttrs(this.view, pos, {
      ...node.attrs,
      width: Math.round(width),
      height: Math.round(height),
    });
  }

  update(node: PMNode): boolean {
    if (node.type.name !== FIGURE_NODE) return false;
    this.syncAttrs(node.attrs as Record<string, unknown>);
    return true;
  }

  selectNode(): void {
    this.dom.classList.add("aw-figure--selected");
  }

  deselectNode(): void {
    this.dom.classList.remove("aw-figure--selected");
  }

  /** Never re-parse our own attribute writes; always track content changes. */
  ignoreMutation(m: ViewMutationRecord): boolean {
    if (m.type === "selection") return false;
    const target = m.target as Node;
    const inContent =
      !!this.contentDOM && (target === this.contentDOM || this.contentDOM.contains(target));
    return !inContent;
  }

  destroy(): void {
    this.handles = [];
    this.rotateHandle = null;
  }
}
