// ============================================================================
// Project Render - tree rendering for projects/sections/documents
// ============================================================================
// Pure extraction (phase 3, step 4 of the refactoring plan). No logic change.
// Shared state comes live from ./project-state; entity-indexing actions from
// ./project-indexing. The remaining collaborators (selection, save/close
// guards, creation/deletion handlers) stay in project-panel.ts and are
// imported statically here: every one of them is a hoisted `function`
// declaration used only at runtime (inside event handlers), so the existing
// project-panel <-> project-render cycle follows the same pattern as the
// pre-existing project-panel <-> chat cycle.

import { updateProject, updateSection, updateDocument } from "../database/db";
import { sendProgrammaticMessage } from "../ai-panel/chat";
import { getTemplate } from "../templates/apply";
import { openColorPicker, applyItemColors, createColorBtn } from "./color-picker";
import { sign } from "./signs";
import { parseItemBoxStyle, applyItemBoxStyle, applyItemBoxImage } from "./item-box-style";
import {
  PROJECT_SORT_OPTIONS,
  getProjectSortMode,
  setProjectSortMode,
  sortProjects,
  type ProjectSortMode,
} from "./project-order";
import { initProjectListSortable } from "./project-list-dnd";
import { resolveImageSrc } from "./image-uploader";
import { writeDocumentCrumbs } from "./doc-crumbs";
import { writeDocumentFormat } from "./title-block";
import {
  currentProject,
  currentSection,
  currentDocument,
  projects,
  documents,
  sections,
  expandedSections,
  childSectionsOf,
} from "./project-state";
import { getSections, getDocuments } from "../database/db";
import {
  updateIndexIndicators,
  handleIndexDocument,
  handleIndexSection,
  handleIndexProject,
} from "./project-indexing";
import {
  selectDocument,
  selectProject,
  toggleAndSelectSection,
  loadSections,
  handleCloseDocument,
  handleSaveDocument,
  handleNewSection,
  handleNewDocument,
  handleDeleteProject,
  handleDeleteSection,
  handleDeleteDocument,
} from "./project-panel";
import { initSortable } from "./project-dnd";

import type { Project, Section, Document } from "../types/database";

/**
 * I segni della riga (progetto, sezione, documento) vivono in `signs.ts`, un
 * modulo solo: la riga di render e il pulsante Customize di color-picker
 * chiedono a lui, niente copie del medesimo SVG.
 */

/**
 * Aggiorna le classi "active" (cornice blu) su documenti e sezioni in modo
 * mirato, senza un renderProjectsList() completo. Usato da selectDocument()
 * per far seguire la cornice al click senza lag.
 */
export function refreshActiveHighlight(docId: string, sectionId: string | null): void {
  document.querySelectorAll(".document-item.active").forEach((el) => el.classList.remove("active"));
  const docEl = document.querySelector(`.document-item[data-id="${docId}"]`);
  if (docEl) docEl.classList.add("active");

  document.querySelectorAll(".section-item.active").forEach((el) => el.classList.remove("active"));
  if (sectionId) {
    const secEl = document.querySelector(`.section-item[data-id="${sectionId}"]`);
    if (secEl) secEl.classList.add("active");
  }
}

// ============================================================================
// RENDERING
// ============================================================================

/**
 * Mostra o nasconde i quattro pulsanti d'azione del pannello quando c'è un
 * progetto aperto: la decisione è una sola per tutti.
 */
function setProjectActionButtons(visible: boolean): void {
  const display = visible ? "inline-flex" : "none";
  for (const id of ["btn-back-projects", "btn-ai-settings", "btn-read-project", "btn-save-db"]) {
    const btn = document.getElementById(id);
    if (btn) btn.style.display = display;
  }
}

/**
 * L'header della lista progetti: titolo a sinistra, tendina dell'ordine a
 * destra. Il cambio riscrive la scelta e ridisegna la lista.
 */
function renderProjectSortHeader(mode: ProjectSortMode): HTMLElement {
  const header = document.createElement("div");
  header.className = "project-panel__list-header";
  header.innerHTML = `
      <span class="project-panel__list-title">Select a project:</span>
      <select class="project-sort" id="project-sort" aria-label="Sort projects">
        ${PROJECT_SORT_OPTIONS.map(
          (o) => `<option value="${o.value}" ${o.value === mode ? "selected" : ""}>${o.label}</option>`
        ).join("")}
      </select>
    `;
  (header.querySelector("#project-sort") as HTMLSelectElement | null)?.addEventListener(
    "change",
    (e) => {
      setProjectSortMode((e.target as HTMLSelectElement).value as ProjectSortMode);
      renderProjectsList();
    }
  );
  return header;
}

/**
 * Riempie `.projects-list` con i progetti nell'ordine scelto; in modalità
 * manuale attiva anche il trascinamento dell'elenco.
 */
function appendProjectList(container: HTMLElement, mode: ProjectSortMode): void {
  const list = document.createElement("div");
  list.className = "projects-list";
  list.dataset.sortMode = mode;

  for (const project of sortProjects(projects, mode)) {
    list.appendChild(createProjectElement(project));
  }
  container.appendChild(list);

  if (mode === "manual") initProjectListSortable(list);
}

export function renderProjectsList(): void {
  const container = document.getElementById("projects-list");
  if (!container) return;

  setProjectActionButtons(!!currentProject);

  container.innerHTML = "";

  if (projects.length === 0) {
    container.innerHTML = `
      <div class="project-panel__empty">
        <p>No projects</p>
        <p class="hint">Click "+" to create one</p>
      </div>
    `;
    return;
  }

  // Se nessun progetto selezionato, mostra lista
  if (!currentProject) {
    // Header: titolo a sinistra, tendina dell'ordine a destra.
    const mode = getProjectSortMode();
    container.appendChild(renderProjectSortHeader(mode));
    appendProjectList(container, mode);
    return;
  }

  // Mostra solo il progetto attivo con la sua gerarchia
  const activeProjectEl = createActiveProjectElement(currentProject);
  container.appendChild(activeProjectEl);

  updateIndexIndicators();

  // Init SortableJS after DOM is rendered
  initSortable();
}

/**
 * The text of the title bar: `project / section / document`, or the project
 * name alone when no document is open.
 *
 * This used to be written by hand in four places - `selectDocument` and
 * `selectProject` in project-panel.ts, the project rename and the project
 * colour picker here - each with its own two-branch copy. Four copies of one
 * decision means four ways to fall behind: change the composition in one and
 * the bar tells two different truths about the same project depending on which
 * button was pressed last. One reader, fed by the same state every caller
 * already reads (callers that have just written a new name write it before
 * calling, so this always reads the stored state).
 */
export function refreshTitleBar(): void {
  const titleEl = document.getElementById("document-title");
  if (!titleEl) return;
  if (!currentProject) {
    // Nothing open: the word the label starts with at boot (index.html:27).
    setTitleBarText(titleEl, "Untitled", null);
    return;
  }
  if (currentSection && currentDocument) {
    const parti = [currentProject.name, currentSection.name, currentDocument.title];
    setTitleBarText(titleEl, parti.join(" / "), parti);
    return;
  }
  setTitleBarText(titleEl, currentProject.name, [currentProject.name]);
}

/**
 * Scrive la barra del titolo in un solo posto: testo, briciole e targhetta
 * del formato viaggiano insieme.
 */
function setTitleBarText(titleEl: HTMLElement, text: string, crumbs: string[] | null): void {
  titleEl.textContent = text;
  writeDocumentCrumbs(crumbs);
  writeDocumentFormat();
}

/**
 * Paints the box of a row: the stored style first, then the resolved URL of its
 * background image (the stored value is an app asset path, not a URL).
 */
function paintRowBox(header: HTMLElement, boxStyleJson: string | null | undefined): void {
  const style = parseItemBoxStyle(boxStyleJson);
  applyItemBoxStyle(header, style);
  if (style.bgImage) {
    void resolveImageSrc(style.bgImage).then((url) => {
      if (url) applyItemBoxImage(header, style, url);
    });
  }
}

/**
 * Il ramo delle sezioni sotto un progetto o una sezione, in pre-ordine: ogni
 * genitore prima dei suoi figli, figli ordinati per order_index.
 */
function collectSectionBranch(
  projectSections: Section[],
  itemType: "project" | "section",
  itemId: string
): Section[] {
  const kidsOf = (parentId: string | null): Section[] =>
    projectSections
      .filter((s) => (s.parent_id ?? null) === parentId)
      .sort((a, b) => a.order_index - b.order_index);

  const roots = itemType === "project" ? kidsOf(null) : kidsOf(itemId);
  const branch: Section[] = [];
  const walk = (list: Section[]): void => {
    for (const s of list) {
      branch.push(s);
      walk(kidsOf(s.id));
    }
  };
  walk(roots);
  return branch;
}

/**
 * Copia l'aspetto su tutte le sezioni del ramo e poi sui loro documenti;
 * ogni record si aggiorna da solo, in ordine.
 */
async function applyLookToBranch(
  branch: Section[],
  look: { bg_color: string | null; text_color: string | null; box_style: string | null }
): Promise<void> {
  for (const section of branch) {
    section.bg_color = look.bg_color;
    section.text_color = look.text_color;
    section.box_style = look.box_style;
    section.updated_at = Date.now();
    await updateSection(section);
  }

  for (const section of branch) {
    const docs = await getDocuments(section.id);
    for (const doc of docs) {
      doc.bg_color = look.bg_color;
      doc.text_color = look.text_color;
      doc.box_style = look.box_style;
      doc.updated_at = Date.now();
      await updateDocument(doc);
    }
  }
}

/**
 * «Extend to children»: copies the look of a row onto everything under it.
 * A project reaches its sections, their sub-sections and the documents in
 * them; a section reaches its sub-sections and its documents. The copy is a
 * snapshot — after this, every child owns its values and can be changed on its
 * own, exactly like the row it came from.
 */
async function extendLookToChildren(
  itemType: "project" | "section",
  itemId: string,
  look: { bg_color: string | null; text_color: string | null; box_style: string | null }
): Promise<void> {
  // The tree is read from the database, not from the panel state: from the
  // "Select a project" list there is no open project, and the state holds the
  // sections of the OPEN project only — extending from there found nothing.
  const projectId = itemType === "project" ? itemId : currentProject?.id;
  if (!projectId) return;

  const projectSections = await getSections(projectId);
  const branch = collectSectionBranch(projectSections, itemType, itemId);

  await applyLookToBranch(branch, look);

  // The whole panel state is rebuilt from the database: `loadSections` is the
  // only owner of it (sections plus the documents of every section). Refreshing
  // just the open section's documents left the other rows on the old values —
  // and wiped them from the state when a document happened to be open.
  if (currentProject?.id === projectId) await loadSections(projectId);
  else renderProjectsList();
}

/**
 * La riga del Customize, una volta sola per progetto, sezione e documento:
 * il pulsante palette che apre il color-picker, salva nome/colori/stile e
 * riapplica i colori all'header. Era copiato in tre posti quasi identici —
 * tre copie dello stesso contratto, tre modi di restare indietro.
 */
interface CustomizableRowItem {
  id: string;
  bg_color?: string | null;
  text_color?: string | null;
  selected_style?: string | null;
  box_style?: string | null;
  updated_at?: number;
}

/** The row name, read and written through accessors: the document calls it
 *  `title`, the project and the section call it `name`. */
interface RowName {
  get(): string;
  set(value: string): void;
}

/** Pittura l'aspetto di una riga: colori del nome e box. */
function paintRowLook(
  header: HTMLElement,
  itemType: "project" | "section" | "document",
  item: CustomizableRowItem
): void {
  applyItemColors(header, item.bg_color, item.text_color, itemType);
  paintRowBox(header, item.box_style);
}

function templateStyleNames(): string[] | undefined {
  const tpl = currentProject?.template_type ? getTemplate(currentProject.template_type) : null;
  const names = tpl?.styles?.map((s) => s.name) || [];
  return names.length > 0 ? names : undefined;
}

/**
 * A row was renamed: the open project, section or document can be another copy
 * of the same record (a document is read fresh from the database when opened),
 * so its name is written too before the title bar reads it.
 */
function syncOpenRowName(itemType: "project" | "section" | "document", id: string, newName: string): void {
  if (itemType === "project" && currentProject?.id === id) currentProject.name = newName;
  else if (itemType === "section" && currentSection?.id === id) currentSection.name = newName;
  else if (itemType === "document" && currentDocument?.id === id) currentDocument.title = newName;
}

function makeCustomizeButton<T extends CustomizableRowItem>(
  item: T,
  itemType: "project" | "section" | "document",
  itemName: RowName,
  nameEl: HTMLElement,
  header: HTMLElement,
  persist: (item: T) => Promise<void>,
  onRenamed?: () => void,
  renderName?: (name: string) => void
): HTMLButtonElement {
  const withStyle = itemType === "section" || itemType === "document";
  const btn = createColorBtn(`${itemType}-customize`);
  btn.dataset.cmdKey = itemName.get();
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openColorPicker({
      itemType,
      itemId: item.id,
      currentName: itemName.get(),
      currentBg: item.bg_color,
      currentText: item.text_color,
      currentStyle: withStyle ? item.selected_style : undefined,
      styles: withStyle ? templateStyleNames() : undefined,
      currentBoxStyle: item.box_style,
      targetEl: header,
      canExtendToChildren: itemType !== "document",
      onSave: async (newName, bg, text, style, boxStyleJson, extendToChildren) => {
        itemName.set(newName);
        // La chiave del pulsante è il nome della riga: si aggiorna con lei, o il
        // comando `<tipo>-customize@<nome nuovo>` non lo troverebbe più.
        btn.dataset.cmdKey = newName;
        syncOpenRowName(itemType, item.id, newName);
        item.bg_color = bg;
        item.text_color = text;
        if (withStyle) item.selected_style = style || null;
        item.box_style = boxStyleJson ?? null;
        item.updated_at = Date.now();
        await persist(item);
        if (renderName) renderName(newName);
        else nameEl.textContent = newName;
        applyItemColors(header, bg, text, itemType);
        paintRowBox(header, item.box_style);
        if (onRenamed) onRenamed();
        if (extendToChildren && itemType !== "document") {
          await extendLookToChildren(itemType, item.id, {
            bg_color: bg ?? null,
            text_color: text ?? null,
            box_style: item.box_style ?? null,
          });
        }
      },
      onReset: async () => {
        item.bg_color = undefined;
        item.text_color = undefined;
        if (withStyle) item.selected_style = null;
        item.box_style = null;
        item.updated_at = Date.now();
        await persist(item);
        applyItemColors(header, undefined, undefined, itemType);
        paintRowBox(header, null);
      },
    });
  });
  return btn;
}

/**
 * La riga del progetto, una funzione sola: l'attiva (col titolo in strong, il
 * pulsante Index, la gerarchia delle sezioni) e la riga della lista di
 * selezione erano due copie dello stesso contratto già divergenti.
 */
function createProjectRow(project: Project, active: boolean): HTMLElement {
  const div = document.createElement("div");
  div.className = active ? "project-item active" : "project-item";
  div.dataset.id = project.id;
  div.dataset.type = "project";

  const header = document.createElement("div");
  header.className = "item-header";

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  if (active) nameEl.innerHTML = `<strong>${project.name}</strong>`;
  else nameEl.textContent = project.name;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, project.name, async (newName) => {
      project.name = newName;
      project.updated_at = Date.now();
      await updateProject(project);
      syncOpenRowName("project", project.id, newName);
      if (active) {
        nameEl.innerHTML = `<strong>${newName}</strong>`;
        customizeBtn.dataset.cmdKey = newName;
        refreshTitleBar();
      } else {
        renderProjectsList();
      }
    }, () => {
      if (active) nameEl.innerHTML = `<strong>${project.name}</strong>`;
      else nameEl.textContent = project.name;
    });
  });

  // Container per azioni inline
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  // Pulsante + Section
  const addSectionBtn = document.createElement("button");
  addSectionBtn.dataset.cmd = "project-add-section";
  addSectionBtn.dataset.cmdKey = project.name;
  addSectionBtn.className = "item-action-btn";
  addSectionBtn.innerHTML = sign("folderPlus");
  addSectionBtn.title = "Add section";
  addSectionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleNewSection(project.id);
  });
  actionsEl.appendChild(addSectionBtn);

  // Index: solo sulla riga del progetto attivo
  if (active) {
    const indexBtn = document.createElement("button");
    indexBtn.dataset.cmd = "project-index";
    indexBtn.dataset.cmdKey = project.name;
    indexBtn.className = "item-action-btn index-btn";
    indexBtn.innerHTML = sign("listChecks");
    indexBtn.title = "Index all entities in project";
    indexBtn.dataset.targetType = "project";
    indexBtn.dataset.targetId = project.id;
    indexBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      handleIndexProject(project);
    });
    actionsEl.appendChild(indexBtn);
  }

  // Pulsante elimina
  const deleteBtn = document.createElement("button");
  deleteBtn.dataset.cmd = "project-delete";
  deleteBtn.dataset.cmdKey = project.name;
  deleteBtn.className = "delete-btn";
  deleteBtn.innerHTML = sign("trash");
  deleteBtn.title = "Delete project";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleDeleteProject(project);
  });
  actionsEl.appendChild(deleteBtn);

  // La maniglia del trascinamento esiste solo nella lista, e si vede solo in
  // ordine manuale: trascinare dalla riga intera significherebbe aprire il
  // progetto al rilascio.
  if (!active) {
    const grip = document.createElement("span");
    grip.className = "drag-handle drag-handle-project";
    grip.textContent = "⋮";
    grip.title = "Drag to reorder";
    header.appendChild(grip);
  }

  header.appendChild(nameEl);

  const customizeBtn = makeCustomizeButton(
    project,
    "project",
    { get: () => project.name, set: (v) => { project.name = v; } },
    nameEl,
    header,
    updateProject,
    active ? refreshTitleBar : undefined,
    active ? (n: string) => { nameEl.innerHTML = `<strong>${n}</strong>`; } : undefined
  );
  header.appendChild(customizeBtn);

  header.appendChild(actionsEl);

  // Click sull'header della riga di selezione: apre il progetto. Sulla riga
  // attiva non c'è listener — è già il progetto corrente (idempotente).
  if (!active) {
    // Il nome c'è solo dove il click fa qualcosa: sulla riga già aperta non c'è
    // nessun listener, e un comando che risponde «non è sullo schermo» è la verità.
    header.dataset.cmd = "project-open";
    header.dataset.cmdKey = project.name;
    header.addEventListener("click", async () => {
      if (currentProject?.id === project.id) return;
      const action = await handleCloseDocument();
      if (action === "proceed") {
        selectProject(project);
      }
    });
  }
  div.appendChild(header);

  if (active) {
    // Lista sezioni — render ricorsivo con container radice
    // Regola: .section-children esiste SOLO per figli diretti del container radice
    // (le sezioni top-level con parent_id nullo o orfano). Le sezioni nidificate
    // sono renderizzate dentro il .section-children del rispettivo parent in
    // createSectionElement.
    const sectionsList = document.createElement("div");
    sectionsList.className = "section-children root";
    sectionsList.dataset.parent = "";

    const roots = childSectionsOf(null);
    for (const section of roots) {
      sectionsList.appendChild(createSectionElement(section));
    }
    div.appendChild(sectionsList);
  }

  paintRowLook(header, "project", project);

  return div;
}

export function createActiveProjectElement(project: Project): HTMLElement {
  return createProjectRow(project, true);
}

export function createProjectElement(project: Project): HTMLElement {
  // Usato solo per la lista di selezione (quando nessun progetto è attivo)
  return createProjectRow(project, false);
}

/**
 * La tendina «+» della sezione: pulsante, menu con «Section» e «Document», e
 * il toggle che apre verso il basso o verso l'alto se non c'è spazio.
 */
function createSectionAddDropdown(section: Section, row: HTMLElement): HTMLElement {
  // Pulsante "+" a tendina: crea sottosezione o documento
  const addDropdown = document.createElement("div");
  addDropdown.className = "section-add-dropdown";

  const addToggle = document.createElement("button");
  addToggle.dataset.cmd = "section-add";
  addToggle.dataset.cmdKey = section.name;
  addToggle.type = "button";
  addToggle.className = "item-action-btn";
  addToggle.innerHTML = sign("folderPlus");
  addToggle.title = "Add section or document";
  addDropdown.appendChild(addToggle);

  const addMenu = document.createElement("div");
  addMenu.className = "section-add-menu";
  addMenu.setAttribute("role", "menu");

  const addSecItem = document.createElement("button");
  addSecItem.dataset.cmd = "section-add-section";
  addSecItem.dataset.cmdKey = section.name;
  addSecItem.type = "button";
  addSecItem.className = "section-add-menu__item";
  addSecItem.textContent = "Section";
  addSecItem.title = "Add subsection";
  addSecItem.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAddMenus();
    if (currentProject) handleNewSection(currentProject.id, section.id);
  });
  addMenu.appendChild(addSecItem);

  const addDocItem = document.createElement("button");
  addDocItem.dataset.cmd = "section-add-document";
  addDocItem.dataset.cmdKey = section.name;
  addDocItem.type = "button";
  addDocItem.className = "section-add-menu__item";
  addDocItem.textContent = "Document";
  addDocItem.title = "Add document";
  addDocItem.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAddMenus();
    handleNewDocument(section.id);
  });
  addMenu.appendChild(addDocItem);

  addDropdown.appendChild(addMenu);

  addToggle.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = !addMenu.classList.contains("open");
    closeAddMenus();
    if (willOpen) {
      addMenu.classList.add("open");
      // The row header is a stacking context of its own (`isolation: isolate`,
      // for the box background image): without this the menu's z-index is spent
      // inside it and the later rows, later in the document, paint over it.
      row.classList.add("menu-open");
      // Near the bottom of the list the menu would be cut by the panel's scroll
      // box: when it does not fit below, it opens upward instead.
      addMenu.classList.toggle("up", !hasRoomBelow(addMenu));
    }
  });

  return addDropdown;
}

export function createSectionElement(section: Section): HTMLElement {
  const div = document.createElement("div");
  div.className = "section-item";
  if (currentSection?.id === section.id) {
    div.classList.add("active");
  }
  div.dataset.id = section.id;
  div.dataset.type = "section";

  const header = document.createElement("div");
  header.className = "item-header";

  const dragHandle = document.createElement("span");
  // Section handles carry "section-drag-handle" (see createSectionElement):
  // distinct classes keep the two Sortable engines from cross-matching.
  dragHandle.className = "drag-handle section-drag-handle";
  dragHandle.textContent = "⋮";
  dragHandle.title = "Drag to move";

  const isExpanded = expandedSections.has(section.id);
  const toggleBtn = document.createElement("button");
  toggleBtn.dataset.cmd = "section-toggle";
  toggleBtn.dataset.cmdKey = section.name;
  toggleBtn.className = "section-toggle-btn";
  toggleBtn.textContent = isExpanded ? "▼" : "▶";
  toggleBtn.title = isExpanded ? "Collapse section" : "Expand section";
  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleAndSelectSection(section);
  });

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  nameEl.textContent = section.name;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, section.name, async (newName) => {
      section.name = newName;
      section.updated_at = Date.now();
      await updateSection(section);
      syncOpenRowName("section", section.id, newName);
      renderProjectsList();
      refreshTitleBar();
    });
  });

  // Container per azioni inline
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  // Pulsante "+" a tendina: crea sottosezione o documento
  actionsEl.appendChild(createSectionAddDropdown(section, div));

  // Pulsante "AI": invia i documenti di questa sezione alla chat AI
  const readSectionBtn = document.createElement("button");
  readSectionBtn.dataset.cmd = "section-read-ai";
  readSectionBtn.dataset.cmdKey = section.name;
  readSectionBtn.type = "button";
  readSectionBtn.className = "item-action-btn item-action-word";
  readSectionBtn.textContent = "AI";
  readSectionBtn.title = "Send this section to the AI chat";
  readSectionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sendProgrammaticMessage(`Read all documents in the section "${section.name}". Use the read_section tool with section_id "${section.id}".`);
  });
  actionsEl.appendChild(readSectionBtn);

  const indexBtn = document.createElement("button");
  indexBtn.dataset.cmd = "section-index";
  indexBtn.dataset.cmdKey = section.name;
  indexBtn.className = "item-action-btn index-btn";
  indexBtn.innerHTML = sign("listChecks");
  indexBtn.title = "Index entities in this section";
  indexBtn.dataset.targetType = "section";
  indexBtn.dataset.targetId = section.id;
  indexBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleIndexSection(section);
  });
  actionsEl.appendChild(indexBtn);

  // Pulsante elimina
  const deleteBtn = document.createElement("button");
  deleteBtn.dataset.cmd = "section-delete";
  deleteBtn.dataset.cmdKey = section.name;
  deleteBtn.className = "delete-btn";
  deleteBtn.innerHTML = sign("eraser");
  deleteBtn.title = "Delete section";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleDeleteSection(section);
  });
  actionsEl.appendChild(deleteBtn);

  header.appendChild(dragHandle);
  header.appendChild(toggleBtn);
  header.appendChild(nameEl);

  header.appendChild(
    makeCustomizeButton(
      section,
      "section",
      { get: () => section.name, set: (v) => { section.name = v; } },
      nameEl,
      header,
      updateSection,
      refreshTitleBar
    )
  );

  header.appendChild(actionsEl);

  // Click sull'header (escluso toggle, actions, color button che hanno
  // stopPropagation) = toggle espansione + selezione. Niente timer, niente
  // dblclick handler qui: il rename è gestito esclusivamente da nameEl.
  header.addEventListener("click", () => {
    toggleAndSelectSection(section);
  });

  div.appendChild(header);

  // Multibranch: container figli sezione — SOLO se espansa E ha figli
  // (regola semplificata, identica al pattern di .docs-list)
  const childSections = childSectionsOf(section.id);
  if (isExpanded && childSections.length > 0) {
    const childrenContainer = document.createElement("div");
    childrenContainer.className = "section-children";
    childrenContainer.dataset.parent = section.id;
    for (const child of childSections) {
      childrenContainer.appendChild(createSectionElement(child));
    }
    div.appendChild(childrenContainer);
  }

  // Lista documenti — target di SortableJS "documents". SOLO se la sezione è
  // espansa: una sezione chiusa non ha lista, quindi non può ricevere il
  // drop — e niente "rientra" al collasso dopo lo spostamento.
  const sectionDocs = documents
    .filter((doc) => doc.section_id === section.id)
    .sort((a, b) => a.order_index - b.order_index);
  if (isExpanded && sectionDocs.length > 0) {
    const docsList = document.createElement("div");
    docsList.className = "docs-list";
    sectionDocs.forEach((doc) => {
      const docEl = createDocumentElement(doc);
      docsList.appendChild(docEl);
    });
    div.appendChild(docsList);
  }

  paintRowLook(header, "section", section);

  return div;
}

/**
 * L'apertura del documento dalla riga: un click aspetta 300 ms (il secondo
 * click annulla, il doppio click non apre) e poi chiude il corrente e apre
 * questo se si può procedere.
 */
function wireDocumentOpenClick(header: HTMLElement, doc: Document): void {
  let docClickTimer: ReturnType<typeof setTimeout> | null = null;
  header.dataset.cmd = "document-open";
  header.dataset.cmdKey = doc.title;
  header.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (currentDocument?.id === doc.id) return;
    if (docClickTimer) {
      clearTimeout(docClickTimer);
      docClickTimer = null;
      return;
    }
    docClickTimer = setTimeout(async () => {
      docClickTimer = null;
      const action = await handleCloseDocument();
      if (action === 'proceed') {
        await selectDocument(doc);
      }
    }, 300);
  });
  header.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    if (docClickTimer) {
      clearTimeout(docClickTimer);
      docClickTimer = null;
    }
  });
}

export function createDocumentElement(doc: Document): HTMLElement {
  const div = document.createElement("div");
  div.className = "document-item";
  if (currentDocument?.id === doc.id) {
    div.classList.add("active");
  }
  div.dataset.id = doc.id;
  div.dataset.type = "document";
  div.dataset.sectionId = doc.section_id;

  const header = document.createElement("div");
  header.className = "item-header";

  const dragHandle = document.createElement("span");
  dragHandle.className = "drag-handle doc-drag-handle";
  dragHandle.textContent = "⋮";
  dragHandle.title = "Drag to move";

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  nameEl.textContent = doc.title;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, doc.title, async (newName) => {
      doc.title = newName;
      doc.updated_at = Date.now();
      await updateDocument(doc);
      syncOpenRowName("document", doc.id, newName);
      renderProjectsList();
      refreshTitleBar();
    });
  });

  // Container per azioni inline (save + delete per document)
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  const saveBtn = document.createElement("button");
  saveBtn.dataset.cmd = "document-save";
  saveBtn.dataset.cmdKey = doc.title;
  saveBtn.className = "item-action-btn";
  saveBtn.innerHTML = sign("save");
  saveBtn.title = "Save document";
  saveBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await handleSaveDocument(doc);
  });
  actionsEl.appendChild(saveBtn);

  const aiReadDocBtn = document.createElement("button");
  aiReadDocBtn.dataset.cmd = "document-read-ai";
  aiReadDocBtn.dataset.cmdKey = doc.title;
  aiReadDocBtn.type = "button";
  aiReadDocBtn.className = "item-action-btn item-action-word";
  aiReadDocBtn.textContent = "AI";
  aiReadDocBtn.title = "Send document to AI chat";
  aiReadDocBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sendProgrammaticMessage(`Read the document "${doc.title}". Use the get_document_content tool with document_id "${doc.id}".`);
  });
  actionsEl.appendChild(aiReadDocBtn);

  const indexBtn = document.createElement("button");
  indexBtn.dataset.cmd = "document-index";
  indexBtn.dataset.cmdKey = doc.title;
  indexBtn.className = "item-action-btn index-btn";
  indexBtn.innerHTML = sign("listChecks");
  indexBtn.title = "Index entities in this document";
  indexBtn.dataset.targetType = "document";
  indexBtn.dataset.targetId = doc.id;
  indexBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleIndexDocument(doc);
  });
  actionsEl.appendChild(indexBtn);

  const deleteBtn = document.createElement("button");
  deleteBtn.dataset.cmd = "document-delete";
  deleteBtn.dataset.cmdKey = doc.title;
  deleteBtn.className = "delete-btn";
  deleteBtn.innerHTML = sign("eraser");
  deleteBtn.title = "Delete document";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleDeleteDocument(doc);
  });
  actionsEl.appendChild(deleteBtn);

  header.appendChild(dragHandle);
  header.appendChild(nameEl);

  header.appendChild(
    makeCustomizeButton(
      doc,
      "document",
      { get: () => doc.title, set: (v) => { doc.title = v; } },
      nameEl,
      header,
      updateDocument,
      refreshTitleBar
    )
  );

  header.appendChild(actionsEl);
  wireDocumentOpenClick(header, doc);
  div.appendChild(header);

  paintRowLook(header, "document", doc);

  return div;
}

// ============================================================================
// INLINE RENAME
// ============================================================================

export function startInlineRename(
  el: HTMLElement,
  currentName: string,
  onSave: (newName: string) => Promise<void>,
  onCancel?: () => void,
): void {
  const input = document.createElement("input");
  input.dataset.cmd = "inline-rename";
  input.dataset.cmdKey = currentName;
  input.type = "text";
  input.value = currentName;
  input.className = "inline-rename-input";
  input.setAttribute("aria-label", "Rename");

  el.textContent = "";
  el.appendChild(input);
  input.focus();
  input.select();

  let saved = false;

  const save = async () => {
    if (saved) return;
    saved = true;
    const newName = input.value.trim();
    if (newName && newName !== currentName) {
      await onSave(newName);
    } else {
      if (onCancel) {
        onCancel();
      } else {
        el.textContent = currentName;
      }
    }
  };

  input.addEventListener("blur", () => save());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      input.blur();
    } else if (e.key === "Escape") {
      saved = true;
      if (onCancel) {
        onCancel();
      } else {
        el.textContent = currentName;
      }
    }
  });
}

/** Whether an open menu fits below itself inside the panel's scroll box. */
function hasRoomBelow(menu: HTMLElement): boolean {
  const box = menu.closest(".project-panel__content");
  const bottom = box ? box.getBoundingClientRect().bottom : window.innerHeight;
  return menu.getBoundingClientRect().bottom <= bottom - 4;
}

// --- Menu a tendina "+" delle sezioni: chiusura globale ---
export function closeAddMenus(): void {
  document.querySelectorAll<HTMLElement>(".section-add-menu.open").forEach((m) => {
    m.classList.remove("open");
    m.classList.remove("up");
  });
  document
    .querySelectorAll<HTMLElement>(".section-item.menu-open")
    .forEach((row) => row.classList.remove("menu-open"));
}
document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  if (!target.closest(".section-add-dropdown")) closeAddMenus();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAddMenus();
});

// SortableJS instance wiring (initSortable) stays in project-panel.ts and
// moves to project-dnd.ts in steps 5a/5b; it is imported above because
// renderProjectsList() invokes it after every DOM rebuild.
