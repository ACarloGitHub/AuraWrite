/**
 * Find & Replace — the Word contract (catalogo-strumenti, ELEMENTI):
 *  - case sensitive, WHOLE WORD, REGULAR EXPRESSION: three toggles, one engine;
 *  - a match crosses formatting runs: "parola" written half bold half plain is
 *    still one word, so the search reads the BLOCK's text, not each run's;
 *  - a manual line break (hard_break) separates: no match jumps over it;
 *  - regex replacement understands $1, $& (JS semantics, stated in the title);
 *  - an invalid regex says so in the count, it does not throw and it does not
 *    silently search for nothing.
 * The pure matcher (compileFindMatcher) is exported: the module-level proof
 * (Tests/.../prova_ricerca.mjs) exercises it without opening the program.
 */
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";

const findPluginKey = new PluginKey("findReplace");

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

interface FindResult {
  from: number;
  to: number;
  /** The matched text, kept for the regex replacement ($1, $&). */
  text: string;
}

interface FindState extends FindOptions {
  query: string;
  results: FindResult[];
  activeIndex: number;
  regexError: string | null;
}

let findState: FindState = {
  query: "",
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  results: [],
  activeIndex: -1,
  regexError: null,
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The one matcher. Whole word uses Unicode lookarounds (a letter or a digit
 * or an underscore beside the match disqualifies it — Word's rule, extended
 * to every alphabet). Returns the error instead of throwing: the bar shows it.
 */
export function compileFindMatcher(
  query: string,
  opts: FindOptions,
): { re: RegExp | null; error: string | null } {
  if (!query) return { re: null, error: null };
  let source = opts.regex ? query : escapeRegExp(query);
  if (opts.wholeWord) {
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  }
  const flags = "gu" + (opts.caseSensitive ? "" : "i");
  try {
    return { re: new RegExp(source, flags), error: null };
  } catch (e) {
    return { re: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** One text run of a block: where its text sits in the block, where in the doc. */
interface RunMap {
  at: number;
  pos: number;
  len: number;
}

/** Block-text offset -> document position; null when it lands on a separator. */
function offsetToPos(map: RunMap[], off: number): number | null {
  for (const r of map) {
    if (off >= r.at && off <= r.at + r.len) return r.pos + (off - r.at);
  }
  return null;
}

/** A textblock's text with its run map: text runs glued, anything else is a newline. */
function blockTextMap(node: PMNode, pos: number): { text: string; map: RunMap[] } {
  let text = "";
  const map: RunMap[] = [];
  let cursor = pos + 1;
  node.forEach((child) => {
    if (child.isText) {
      map.push({ at: text.length, pos: cursor, len: child.nodeSize });
      text += child.text || "";
    } else {
      text += "\n";
    }
    cursor += child.nodeSize;
  });
  return { text, map };
}

/** Every match of the matcher inside one block's text, as document ranges. */
function blockMatches(text: string, map: RunMap[], re: RegExp): FindResult[] {
  const out: FindResult[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++; // a regex that matches the empty string: step, never loop
      continue;
    }
    const from = offsetToPos(map, m.index);
    const to = offsetToPos(map, m.index + m[0].length);
    if (from !== null && to !== null && to > from) {
      out.push({ from, to, text: m[0] });
    }
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

export function searchInDoc(doc: PMNode, query: string, opts: FindOptions): FindResult[] {
  const { re, error } = compileFindMatcher(query, opts);
  findState.regexError = error;
  if (!re) return [];
  const results: FindResult[] = [];

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's own text, runs glued back together: a word split by a bold
    // mark is one word again. Anything that is not text (a hard break) is a
    // separator character no plain query contains.
    const { text, map } = blockTextMap(node, pos);
    results.push(...blockMatches(text, map, re));
    return false; // the block is done; its runs were read above
  });

  return results;
}

function buildDecorations(
  doc: PMNode,
  results: FindResult[],
  activeIndex: number,
): DecorationSet {
  const decorations: Decoration[] = [];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.from >= doc.content.size || r.to > doc.content.size) continue;
    const className = i === activeIndex ? "find-highlight-active" : "find-highlight";
    decorations.push(Decoration.inline(r.from, r.to, { class: className }));
  }
  return DecorationSet.create(doc, decorations);
}

/** Forget every result and park the active index before the first. */
function resetFindResults(): void {
  findState.results = [];
  findState.activeIndex = -1;
}

export const findReplacePlugin = new Plugin({
  key: findPluginKey,
  state: {
    init() {
      return DecorationSet.empty;
    },
    apply(tr, prev, _oldState, newState) {
      if (!findState.query) {
        resetFindResults();
        return DecorationSet.empty;
      }

      findState.results = searchInDoc(newState.doc, findState.query, findState);
      if (findState.activeIndex >= findState.results.length) {
        findState.activeIndex = findState.results.length > 0 ? 0 : -1;
      }

      return buildDecorations(newState.doc, findState.results, findState.activeIndex);
    },
  },
  props: {
    decorations(state) {
      return findPluginKey.getState(state) || DecorationSet.empty;
    },
  },
});

export function setFindQuery(query: string, view: EditorView): void {
  findState.query = query;
  findState.activeIndex = query ? 0 : -1;
  announceFind(view);
}

/** The three toggles. Re-runs the current query with the new rule. */
export function setFindOptions(view: EditorView, opts: Partial<FindOptions>): void {
  Object.assign(findState, opts);
  findState.activeIndex = findState.query ? 0 : -1;
  announceFind(view);
}

export function getFindState(): Readonly<FindState> {
  return findState;
}

export function goToFirstMatch(view: EditorView, focusEditor = true): void {
  if (findState.results.length === 0) return;
  findState.activeIndex = 0;
  showActiveResult(view, focusEditor);
}

export function findNext(view: EditorView, focusEditor = false): void {
  if (findState.results.length === 0) return;
  findState.activeIndex = (findState.activeIndex + 1) % findState.results.length;
  showActiveResult(view, focusEditor);
}

export function findPrev(view: EditorView, focusEditor = false): void {
  if (findState.results.length === 0) return;
  findState.activeIndex =
    (findState.activeIndex - 1 + findState.results.length) %
    findState.results.length;
  showActiveResult(view, focusEditor);
}

/** Select the active result (with the focus when asked) and say the search changed. */
function showActiveResult(view: EditorView, focusEditor: boolean): void {
  selectActiveResult(view, focusEditor);
  announceFind(view);
}

function selectActiveResult(view: EditorView, focusEditor = false): void {
  const r = findState.results[findState.activeIndex];
  if (!r) return;
  view.dispatch(
    view.state.tr
      .setSelection(TextSelection.create(view.state.doc, r.from, r.to))
      .scrollIntoView(),
  );
  if (focusEditor) {
    view.focus();
  }
}

/**
 * What a match becomes. Plain search: the replacement is literal. Regex: the
 * match is run through String.replace, so $1..$9 and $& mean what they mean
 * in JavaScript (the toggle's title says it).
 */
function expandedReplacement(r: FindResult, replacement: string, reNoG: RegExp | null): string {
  if (!findState.regex || !reNoG) return replacement;
  return r.text.replace(reNoG, replacement);
}

function replacementMatcher(): RegExp | null {
  if (!findState.regex) return null;
  const { re } = compileFindMatcher(findState.query, findState);
  if (!re) return null;
  return new RegExp(re.source, re.flags.replace("g", ""));
}

/** What a match becomes: its text node, or nothing for a delete (empty replacement). */
function replacementContent(view: EditorView, testo: string): readonly PMNode[] {
  return testo ? [view.state.schema.text(testo)] : [];
}

/** The first result at or after `at`, or the first of all when there is none. */
function nextResultIndexAfter(results: FindResult[], at: number): number {
  for (let i = 0; i < results.length; i++) {
    if (results[i].from >= at) return i;
  }
  return 0;
}

export function replaceOne(view: EditorView, replacement: string): void {
  if (findState.results.length === 0 || findState.activeIndex < 0) return;
  const r = findState.results[findState.activeIndex];
  const reNoG = replacementMatcher();
  const testo = expandedReplacement(r, replacement, reNoG);
  const tr = view.state.tr.replaceWith(r.from, r.to, replacementContent(view, testo));
  view.dispatch(tr);

  findState.results = searchInDoc(view.state.doc, findState.query, findState);

  if (findState.results.length === 0) {
    findState.activeIndex = -1;
  } else {
    const replacedEnd = r.from + testo.length;
    findState.activeIndex = nextResultIndexAfter(findState.results, replacedEnd);
    selectActiveResult(view, true);
  }
  announceFind(view);
}

export function replaceAll(view: EditorView, replacement: string): void {
  if (findState.results.length === 0) return;
  const reNoG = replacementMatcher();
  let tr = view.state.tr;
  const results = [...findState.results].sort((a, b) => b.from - a.from);
  for (const r of results) {
    tr = tr.replaceWith(
      r.from,
      r.to,
      replacementContent(view, expandedReplacement(r, replacement, reNoG)),
    );
  }
  view.dispatch(tr);
  findState.query = "";
  findState.results = [];
  findState.activeIndex = -1;
  announceFind(view);
  view.focus();
}

export function clearFind(view: EditorView): void {
  findState.query = "";
  resetFindResults();
  findState.regexError = null;
  announceFind(view);
}

/** Tell the view the search changed: repaint the decorations and the counter. */
function announceFind(view: EditorView): void {
  triggerUpdate(view);
  updateFindCount();
}

function triggerUpdate(view: EditorView): void {
  view.dispatch(view.state.tr.setMeta(findPluginKey, { findUpdate: true }));
}

/** Write the counter's text and tooltip for the current search state. */
function paintFindCount(el: HTMLElement): void {
  if (findState.regexError) {
    el.textContent = "Regex?";
    el.title = findState.regexError;
    return;
  }
  el.title = "";
  if (findState.results.length === 0) {
    el.textContent = findState.query ? "No results" : "";
    return;
  }
  el.textContent = `${findState.activeIndex + 1}/${findState.results.length}`;
}

function updateFindCount(): void {
  const el = document.getElementById("find-count");
  const input = document.getElementById("find-input");
  if (input) input.classList.toggle("find-bar__input--invalid", !!findState.regexError);
  if (!el) return;
  paintFindCount(el);
}
