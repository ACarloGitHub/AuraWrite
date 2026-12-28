import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export const linkPluginKey = new PluginKey("linkPopover");

interface LinkRange {
  from: number;
  to: number;
}

let popoverEl: HTMLElement | null = null;
let currentView: EditorView | null = null;
let currentLinkRange: LinkRange | null = null;

const POPOVER_MARKUP = `
    <div class="link-popover__row">
      <input type="url" class="link-popover__input" placeholder="https://example.com" />
    </div>
    <div class="link-popover__row link-popover__actions">
      <button class="link-popover__btn link-popover__btn--apply" title="Apply link">Apply</button>
      <button class="link-popover__btn link-popover__btn--remove" title="Remove link">Remove</button>
      <button class="link-popover__btn link-popover__btn--cancel" title="Cancel">Cancel</button>
    </div>
  `;

function createPopover(): HTMLElement {
  if (popoverEl) return popoverEl;

  popoverEl = document.createElement("div");
  popoverEl.className = "link-popover hidden";
  popoverEl.innerHTML = POPOVER_MARKUP;

  document.body.appendChild(popoverEl);
  wirePopoverEvents(popoverEl);

  return popoverEl;
}

function popoverInput(popover: HTMLElement): HTMLInputElement {
  return popover.querySelector(".link-popover__input") as HTMLInputElement;
}

function popoverButton(
  popover: HTMLElement,
  kind: "apply" | "remove" | "cancel",
): HTMLButtonElement {
  return popover.querySelector(`.link-popover__btn--${kind}`) as HTMLButtonElement;
}

function wirePopoverEvents(popover: HTMLElement): void {
  const input = popoverInput(popover);
  const btnApply = popoverButton(popover, "apply");
  const btnRemove = popoverButton(popover, "remove");
  const btnCancel = popoverButton(popover, "cancel");

  input.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closePopoverAndFocus();
    }
  });

  btnApply.addEventListener("click", (e: MouseEvent) => {
    e.preventDefault();
    applyLink();
  });

  btnRemove.addEventListener("click", (e: MouseEvent) => {
    e.preventDefault();
    removeLink();
  });

  btnCancel.addEventListener("click", (e: MouseEvent) => {
    e.preventDefault();
    closePopoverAndFocus();
  });

  popover.addEventListener("mousedown", (e: MouseEvent) => {
    e.preventDefault();
  });
}

function applyLink(): void {
  if (!currentView || !popoverEl) return;

  const input = popoverInput(popoverEl);
  let url = input.value.trim();

  if (!url) {
    removeLink();
    return;
  }

  if (!isValidUrl(url)) {
    input.classList.add("link-popover__input--error");
    input.focus();
    return;
  }

  input.classList.remove("link-popover__input--error");
  const { state } = currentView;
  const linkType = state.schema.marks.link;
  if (!linkType) return;

  const { from, to } = state.selection;

  if (from === to) {
    if (!currentLinkRange) {
      closePopoverAndFocus();
      return;
    }
    const mark = linkType.create({ href: url });
    const tr = state.tr.addMark(currentLinkRange.from, currentLinkRange.to, mark);
    currentView.dispatch(tr);
    closePopoverAndFocus();
    return;
  }

  const mark = linkType.create({ href: url });
  const tr = state.tr.addMark(from, to, mark);
  currentView.dispatch(tr);
  closePopoverAndFocus();
}

function removeLink(): void {
  if (!currentView) return;

  const { state } = currentView;
  const linkType = state.schema.marks.link;
  if (!linkType) return;

  const { from, to } = state.selection;
  const rangeFrom = from === to && currentLinkRange ? currentLinkRange.from : from;
  const rangeTo = from === to && currentLinkRange ? currentLinkRange.to : to;

  const tr = state.tr.removeMark(rangeFrom, rangeTo, linkType);
  currentView.dispatch(tr);
  closePopoverAndFocus();
}

function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ["http:", "https:", "file:", "mailto:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function linkRangeForPosition(view: EditorView, href: string, pos: number): LinkRange | null {
  const state = view.state;
  const linkType = state.schema.marks.link;
  if (!linkType) return null;
  let found: LinkRange | null = null;
  let current: (LinkRange & { mark: { eq(other: unknown): boolean } }) | null = null;
  const closeSpan = () => {
    if (current && current.from <= pos && pos <= current.to) {
      found = { from: current.from, to: current.to };
    }
    current = null;
  };
  state.doc.descendants((node, nodePos) => {
    if (!node.isInline) return true;
    const mark = node.marks.find((m) => m.type === linkType && m.attrs.href === href);
    if (!mark) {
      closeSpan();
      return false;
    }
    const from = nodePos;
    const to = nodePos + node.nodeSize;
    if (current && current.to === from && current.mark.eq(mark)) {
      current.to = to;
    } else {
      closeSpan();
      current = { from, to, mark };
    }
    return false;
  });
  closeSpan();
  return found;
}

function linkRangeFromDom(view: EditorView, linkEl: Element, href: string): LinkRange | null {
  const walker = document.createTreeWalker(linkEl, NodeFilter.SHOW_TEXT);
  const text = walker.nextNode();
  if (!text) return null;
  let pos: number;
  try {
    pos = view.posAtDOM(text, 0);
  } catch {
    return null;
  }
  return linkRangeForPosition(view, href, pos);
}

function clampedPopoverLeft(centerX: number, width: number, viewportWidth: number): number {
  let left = centerX - width / 2;
  if (left < 8) left = 8;
  if (left + width > viewportWidth - 8) {
    left = viewportWidth - width - 8;
  }
  return left;
}

function positionPopover(view: EditorView, anchorRange?: LinkRange | null): void {
  if (!popoverEl) return;

  const { from, to } = anchorRange ?? view.state.selection;
  const startCoords = view.coordsAtPos(from);
  const endCoords = view.coordsAtPos(to);

  const popoverRect = popoverEl.getBoundingClientRect();
  const centerX = (startCoords.left + endCoords.left) / 2;
  const left = clampedPopoverLeft(centerX, popoverRect.width, window.innerWidth);
  const top = startCoords.bottom + 8;

  popoverEl.style.left = `${left}px`;
  popoverEl.style.top = `${top}px`;
}

function showPopover(
  view: EditorView,
  existingHref?: string,
  existingRange?: LinkRange | null,
  anchorRange?: LinkRange | null,
): void {
  const popover = createPopover();
  const input = popoverInput(popover);
  const btnRemove = popoverButton(popover, "remove");

  currentView = view;
  currentLinkRange = existingHref
    ? existingRange ?? linkRangeForPosition(view, existingHref, view.state.selection.from)
    : null;

  if (existingHref) {
    input.value = existingHref;
    btnRemove.style.display = "";
  } else {
    input.value = "";
    btnRemove.style.display = "none";
  }

  popover.classList.remove("hidden");
  input.classList.remove("link-popover__input--error");

  requestAnimationFrame(() => {
    positionPopover(view, anchorRange ?? null);
    input.focus();
  });
}

function closePopover(): void {
  if (popoverEl) {
    popoverEl.classList.add("hidden");
  }
  currentView = null;
  currentLinkRange = null;
}

function closePopoverAndFocus(): void {
  const view = currentView;
  closePopover();
  view?.focus();
}

function linkOnAncestors(view: EditorView): { pos: number; href: string } | null {
  const { state } = view;
  const { $from } = state.selection;
  const linkType = state.schema.marks.link;
  if (!linkType) return null;

  for (let d = $from.depth; d >= 0; d--) {
    const marks = $from.node(d).marks;
    const linkMark = marks.find((m) => m.type === linkType);
    if (linkMark) {
      return { pos: $from.start(d), href: linkMark.attrs.href };
    }
  }

  return null;
}

function linkBeforeCursor(view: EditorView): { pos: number; href: string } | null {
  const { state } = view;
  const { $from } = state.selection;
  const linkType = state.schema.marks.link;
  if (!linkType) return null;

  const nodeBefore = $from.nodeBefore;
  if (nodeBefore && nodeBefore.isText) {
    const linkMark = nodeBefore.marks.find((m) => m.type === linkType);
    if (linkMark) {
      return { pos: $from.pos - nodeBefore.text!.length, href: linkMark.attrs.href };
    }
  }

  return null;
}

function isInsideLink(view: EditorView): { pos: number; href: string } | null {
  if (!view.state.schema.marks.link) return null;
  return linkOnAncestors(view) ?? linkBeforeCursor(view);
}

export function openLinkPopover(view: EditorView): void {
  const existingLink = isInsideLink(view);
  if (existingLink) {
    showPopover(view, existingLink.href);
  } else {
    const { from, to } = view.state.selection;
    if (from === to) {
      view.focus();
      return;
    }
    showPopover(view);
  }
}

export function closeLinkPopover(): void {
  closePopover();
}

function handleLinkMouseDown(view: EditorView, event: MouseEvent): boolean {
  const target = event.target as HTMLElement;
  if (target.closest(".link-popover")) return false;

  if (popoverEl && !popoverEl.classList.contains("hidden")) {
    closePopover();
  }
  return false;
}

function handleLinkClick(view: EditorView, event: MouseEvent): boolean {
  const target = event.target as HTMLElement;
  const linkEl = target.closest("a");
  if (linkEl && view.dom.contains(linkEl)) {
    const href = linkEl.getAttribute("href");
    if (href) {
      event.preventDefault();
      const range = linkRangeFromDom(view, linkEl, href);
      showPopover(view, href, range, range);
    }
  }
  return false;
}

export const linkPopoverPlugin = new Plugin({
  key: linkPluginKey,
  props: {
    handleDOMEvents: {
      mousedown: handleLinkMouseDown,
      click: handleLinkClick,
    },
  },
});

export function toggleLink(view: EditorView): void {
  openLinkPopover(view);
}
