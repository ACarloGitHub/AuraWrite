// File extensions and Save As filters for the CodeMirror code editor.
//
// Data-only module (no CodeMirror import) so it can be required from anywhere
// without pulling the editor into the initial bundle.

type SaveFilter = { name: string; extensions: string[] };

/** A save filter: the name the dialog shows and the extensions it accepts. */
function saveFilter(name: string, extensions: string[]): SaveFilter {
  return { name, extensions };
}

/** Save As filters (system dialog) for the formats CodeMirror supports. */
export const CODEMIRROR_FILTERS: SaveFilter[] = [
  saveFilter("HTML", ["html", "htm"]),
  saveFilter("XML / XHTML / SVG", ["xml", "xhtml", "svg"]),
  saveFilter("CSS", ["css"]),
  saveFilter("Less", ["less"]),
  saveFilter("Sass / SCSS", ["scss", "sass"]),
  saveFilter("JavaScript / TypeScript", ["js", "mjs", "cjs", "jsx", "ts", "tsx"]),
  saveFilter("JSON", ["json"]),
  saveFilter("Markdown", ["md", "markdown"]),
  saveFilter("YAML", ["yaml", "yml"]),
  saveFilter("Python", ["py"]),
  saveFilter("SQL", ["sql"]),
  saveFilter("Java", ["java"]),
  saveFilter("C / C++", ["c", "cc", "cpp", "cxx", "h", "hh", "hpp", "hxx"]),
  saveFilter("Rust", ["rs"]),
  saveFilter("Go", ["go"]),
  saveFilter("PHP", ["php"]),
  saveFilter("WebAssembly", ["wast", "wat"]),
  saveFilter("Vue", ["vue"]),
  saveFilter("Liquid", ["liquid"]),
  saveFilter("Jinja", ["jinja", "j2"]),
  saveFilter("Plain Text", ["txt"]),
];

/**
 * File extensions supported by the installed CodeMirror language modules: what
 * the ebook tree asks before it lets a file be clicked open
 * (`isOpenableFile`, ebook/tree.ts). Built from the filters above, so a new
 * language is one edit and not two lists that must be kept in step.
 *
 * Note the other list: `languageForExtension` in codemirror-editor.ts maps an
 * extension to its highlighting module and deliberately holds one entry more -
 * `angular`, from `@codemirror/lang-angular`, one of the 21 official modules
 * (wiki/concepts/ebook-publishing.md, "Moduli linguaggio"). No file extension
 * maps to Angular templates (they are *.component.html), so today it is only
 * reachable through the language field planned for the Coder mode, which will
 * let the user type an extension by hand (wiki/concepts/coder-writer-mode.md,
 * UI section). It is kept on purpose, not left over.
 */
export const CODEMIRROR_EXTENSIONS: string[] = CODEMIRROR_FILTERS.flatMap((f) => f.extensions);
