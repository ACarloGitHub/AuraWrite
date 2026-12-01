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
import { parseItemStyle, paintItemStyle } from "./item-style";
import { writeDocumentCrumbs } from "./doc-crumbs";
import {
  currentProject,
  currentSection,
  currentDocument,
  projects,
  documents,
  expandedSections,
  childSectionsOf,
} from "./project-state";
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
  handleCloseDocument,
  handleSaveDocument,
  handleNewSection,
  handleNewDocument,
  handleDeleteProject,
  handleDeleteSection,
  handleDeleteDocument,
} from "./project-panel";
import { initSortable } from "./project-dnd";

/**
 * I segni della riga di progetto, sezione e documento. Lucide, ISC, 24x24 al
 * tratto 1,5 come il resto della shell; scelti da Carlo il 30-11 sulla tavola 14
 * di `raw/progetto-gui/icone/`.
 */
const SIGNS = {
  folderPlus:
    '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  listChecks:
    '<path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>',
  trash: '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  eraser:
    '<path d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21"/><path d="m5.082 11.09 8.828 8.828"/>',
  save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
} as const;

function sign(name: keyof typeof SIGNS): string {
  return `<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">${SIGNS[name]}</svg>`;
}
import type { Project, Section, Document } from "../types/database";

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

export function renderProjectsList(): void {
  const container = document.getElementById("projects-list");
  if (!container) return;

  const btnBackProjects = document.getElementById("btn-back-projects");
  if (btnBackProjects) {
    btnBackProjects.style.display = currentProject ? "inline-flex" : "none";
  }
  const btnAiSettings = document.getElementById("btn-ai-settings");
  if (btnAiSettings) {
    btnAiSettings.style.display = currentProject ? "inline-flex" : "none";
  }
  const btnReadProject = document.getElementById("btn-read-project");
  if (btnReadProject) {
    btnReadProject.style.display = currentProject ? "inline-flex" : "none";
  }
  const btnSaveDb = document.getElementById("btn-save-db");
  if (btnSaveDb) {
    btnSaveDb.style.display = currentProject ? "inline-flex" : "none";
  }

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
    // Header con titolo
    const header = document.createElement("div");
    header.className = "project-panel__list-header";
    header.innerHTML = `
      <span class="project-panel__list-title">Select a project:</span>
    `;
    container.appendChild(header);

    projects.forEach((project) => {
      const projectEl = createProjectElement(project);
      container.appendChild(projectEl);
    });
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
    titleEl.textContent = "Untitled";
    writeDocumentCrumbs(null);
    return;
  }
  if (currentSection && currentDocument) {
    const parti = [currentProject.name, currentSection.name, currentDocument.title];
    titleEl.textContent = parti.join(" / ");
    writeDocumentCrumbs(parti);
    return;
  }
  titleEl.textContent = currentProject.name;
  writeDocumentCrumbs([currentProject.name]);
}

export function createActiveProjectElement(project: Project): HTMLElement {
  const div = document.createElement("div");
  div.className = "project-item active";

  // Header del progetto con azioni
  const header = document.createElement("div");
  header.className = "item-header";

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  nameEl.innerHTML = `<strong>${project.name}</strong>`;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, project.name, async (newName) => {
      project.name = newName;
      project.updated_at = Date.now();
      await updateProject(project);
      nameEl.innerHTML = `<strong>${newName}</strong>`;
      refreshTitleBar();
    }, () => {
      nameEl.innerHTML = `<strong>${project.name}</strong>`;
    });
  });

  // Container per azioni inline
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  // Pulsante + Section
  const addSectionBtn = document.createElement("button");
  addSectionBtn.className = "item-action-btn";
  addSectionBtn.innerHTML = sign("folderPlus");
  addSectionBtn.title = "Add section";
  addSectionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleNewSection(project.id);
  });
  actionsEl.appendChild(addSectionBtn);

  const indexBtn = document.createElement("button");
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

  // Pulsante elimina
  const deleteBtn = document.createElement("button");
  deleteBtn.className = "delete-btn";
  deleteBtn.innerHTML = sign("trash");
  deleteBtn.title = "Delete project";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleDeleteProject(project);
  });
  actionsEl.appendChild(deleteBtn);

  header.appendChild(nameEl);

  const colorBtnProject = createColorBtn();
  colorBtnProject.addEventListener("click", (e) => {
    e.stopPropagation();
    openColorPicker({
      itemType: "project",
      itemId: project.id,
      currentName: project.name,
      currentBg: project.bg_color,
      currentText: project.text_color,
      currentStyleJson: project.style_json,
      onSave: async (newName, bg, text, _style, styleJson) => {
        project.name = newName;
        project.bg_color = bg;
        project.text_color = text;
        project.style_json = styleJson;
        project.updated_at = Date.now();
        await updateProject(project);
        nameEl.innerHTML = `<strong>${newName}</strong>`;
        applyItemColors(header, bg, text, "project");
        paintItemStyle(header, parseItemStyle(styleJson));
        refreshTitleBar();
      },
      onReset: async () => {
        project.bg_color = undefined;
        project.text_color = undefined;
        project.style_json = undefined;
        project.updated_at = Date.now();
        await updateProject(project);
        applyItemColors(header, undefined, undefined, "project");
        paintItemStyle(header, parseItemStyle(null));
      },
    });
  });
  header.appendChild(colorBtnProject);

  header.appendChild(actionsEl);
  div.appendChild(header);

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

  applyItemColors(header, project.bg_color, project.text_color, "project");
  paintItemStyle(header, parseItemStyle(project.style_json));

  return div;
}

export function createProjectElement(project: Project): HTMLElement {
  // Usato solo per la lista di selezione (quando nessun progetto è attivo)
  const div = document.createElement("div");
  div.className = "project-item";

  const header = document.createElement("div");
  header.className = "item-header";

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  nameEl.textContent = project.name;
  nameEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startInlineRename(nameEl, project.name, async (newName) => {
      project.name = newName;
      project.updated_at = Date.now();
      await updateProject(project);
      renderProjectsList();
    });
  });

  // Container per azioni inline
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  // Pulsante + Section
  const addSectionBtn = document.createElement("button");
  addSectionBtn.className = "item-action-btn";
  addSectionBtn.innerHTML = sign("folderPlus");
  addSectionBtn.title = "Add section";
  addSectionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleNewSection(project.id);
  });
  actionsEl.appendChild(addSectionBtn);

  // Pulsante elimina
  const deleteBtn = document.createElement("button");
  deleteBtn.className = "delete-btn";
  deleteBtn.innerHTML = sign("trash");
  deleteBtn.title = "Delete project";
  deleteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handleDeleteProject(project);
  });
  actionsEl.appendChild(deleteBtn);

  const colorBtnProjectList = createColorBtn();
  colorBtnProjectList.addEventListener("click", (e) => {
    e.stopPropagation();
    openColorPicker({
      itemType: "project",
      itemId: project.id,
      currentName: project.name,
      currentBg: project.bg_color,
      currentText: project.text_color,
      currentStyleJson: project.style_json,
      onSave: async (newName, bg, text, _style, styleJson) => {
        project.name = newName;
        project.bg_color = bg;
        project.text_color = text;
        project.style_json = styleJson;
        project.updated_at = Date.now();
        await updateProject(project);
        nameEl.textContent = newName;
        applyItemColors(header, bg, text, "project");
        paintItemStyle(header, parseItemStyle(styleJson));
      },
      onReset: async () => {
        project.bg_color = undefined;
        project.text_color = undefined;
        project.style_json = undefined;
        project.updated_at = Date.now();
        await updateProject(project);
        applyItemColors(header, undefined, undefined, "project");
        paintItemStyle(header, parseItemStyle(null));
      },
    });
  });

  header.appendChild(nameEl);
  header.appendChild(colorBtnProjectList);
  header.appendChild(actionsEl);

  // Click sull'header del progetto attivo: idempotente (se è già il progetto
  // corrente, non fa nulla). Il rename è gestito esclusivamente da nameEl
  // (dblclick), quindi qui niente timer.
  header.addEventListener("click", async () => {
    if (currentProject?.id === project.id) return;
    const action = await handleCloseDocument();
    if (action === 'proceed') {
      selectProject(project);
    }
  });
  div.appendChild(header);

  applyItemColors(header, project.bg_color, project.text_color, "project");
  paintItemStyle(header, parseItemStyle(project.style_json));

  return div;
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
      renderProjectsList();
    });
  });

  // Container per azioni inline
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  // Pulsante "+" a tendina: crea sottosezione o documento
  const addDropdown = document.createElement("div");
  addDropdown.className = "section-add-dropdown";

  const addToggle = document.createElement("button");
  addToggle.type = "button";
  addToggle.className = "item-action-btn";
  addToggle.innerHTML = sign("folderPlus");
  addToggle.title = "Add section or document";
  addDropdown.appendChild(addToggle);

  const addMenu = document.createElement("div");
  addMenu.className = "section-add-menu";
  addMenu.setAttribute("role", "menu");

  const addSecItem = document.createElement("button");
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
    if (willOpen) addMenu.classList.add("open");
  });

  actionsEl.appendChild(addDropdown);

  // Pulsante "AI": invia i documenti di questa sezione alla chat AI
  const readSectionBtn = document.createElement("button");
  readSectionBtn.type = "button";
  readSectionBtn.className = "item-action-btn";
  readSectionBtn.textContent = "AI";
  readSectionBtn.title = "Send this section to the AI chat";
  readSectionBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sendProgrammaticMessage(`Read all documents in the section "${section.name}". Use the read_section tool with section_id "${section.id}".`);
  });
  actionsEl.appendChild(readSectionBtn);

  const indexBtn = document.createElement("button");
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

  const colorBtnSection = createColorBtn();
  colorBtnSection.addEventListener("click", (e) => {
    e.stopPropagation();
    const tpl = currentProject?.template_type ? getTemplate(currentProject.template_type) : null;
    const tplStyles = tpl?.styles?.map(s => s.name) || [];
    openColorPicker({
      itemType: "section",
      itemId: section.id,
      currentName: section.name,
      currentBg: section.bg_color,
      currentText: section.text_color,
      currentStyle: section.selected_style,
      styles: tplStyles.length > 0 ? tplStyles : undefined,
      currentStyleJson: section.style_json,
      onSave: async (newName, bg, text, style, styleJson) => {
        section.name = newName;
        section.bg_color = bg;
        section.text_color = text;
        section.selected_style = style || null;
        section.style_json = styleJson;
        section.updated_at = Date.now();
        await updateSection(section);
        nameEl.textContent = newName;
        applyItemColors(header, bg, text, "section");
        paintItemStyle(header, parseItemStyle(styleJson));
      },
      onReset: async () => {
        section.bg_color = undefined;
        section.text_color = undefined;
        section.selected_style = null;
        section.style_json = undefined;
        section.updated_at = Date.now();
        await updateSection(section);
        applyItemColors(header, undefined, undefined, "section");
        paintItemStyle(header, parseItemStyle(null));
      },
    });
  });
  header.appendChild(colorBtnSection);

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

  // Lista documenti — target di SortableJS "documents"
  const docsList = document.createElement("div");
  docsList.className = "docs-list";

  const sectionDocs = documents
    .filter((doc) => doc.section_id === section.id)
    .sort((a, b) => a.order_index - b.order_index);
  if (isExpanded && sectionDocs.length > 0) {
    sectionDocs.forEach((doc) => {
      const docEl = createDocumentElement(doc);
      docsList.appendChild(docEl);
    });
  }
  div.appendChild(docsList);

  applyItemColors(header, section.bg_color, section.text_color, "section");
  paintItemStyle(header, parseItemStyle(section.style_json));

  return div;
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
      renderProjectsList();
    });
  });

  // Container per azioni inline (save + delete per document)
  const actionsEl = document.createElement("div");
  actionsEl.className = "item-actions";

  const saveBtn = document.createElement("button");
  saveBtn.className = "item-action-btn item-action-btn--plain";
  saveBtn.innerHTML = sign("save");
  saveBtn.title = "Save document";
  saveBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await handleSaveDocument(doc);
  });
  actionsEl.appendChild(saveBtn);

  const aiReadDocBtn = document.createElement("button");
  aiReadDocBtn.className = "item-action-btn";
  aiReadDocBtn.textContent = "AI";
  aiReadDocBtn.title = "Send document to AI chat";
  aiReadDocBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sendProgrammaticMessage(`Read the document "${doc.title}". Use the get_document_content tool with document_id "${doc.id}".`);
  });
  actionsEl.appendChild(aiReadDocBtn);

  const indexBtn = document.createElement("button");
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

  const colorBtnDoc = createColorBtn();
  colorBtnDoc.addEventListener("click", (e) => {
    e.stopPropagation();
    const tpl = currentProject?.template_type ? getTemplate(currentProject.template_type) : null;
    const tplStyles = tpl?.styles?.map(s => s.name) || [];
    openColorPicker({
      itemType: "document",
      itemId: doc.id,
      currentName: doc.title,
      currentBg: doc.bg_color,
      currentText: doc.text_color,
      currentStyle: doc.selected_style,
      styles: tplStyles.length > 0 ? tplStyles : undefined,
      currentStyleJson: doc.style_json,
      onSave: async (newName, bg, text, style, styleJson) => {
        doc.title = newName;
        doc.bg_color = bg;
        doc.text_color = text;
        doc.selected_style = style || null;
        doc.style_json = styleJson;
        doc.updated_at = Date.now();
        await updateDocument(doc);
        nameEl.textContent = newName;
        applyItemColors(header, bg, text, "document");
        paintItemStyle(header, parseItemStyle(styleJson));
      },
      onReset: async () => {
        doc.bg_color = undefined;
        doc.text_color = undefined;
        doc.selected_style = null;
        doc.style_json = undefined;
        doc.updated_at = Date.now();
        await updateDocument(doc);
        applyItemColors(header, undefined, undefined, "document");
        paintItemStyle(header, parseItemStyle(null));
      },
    });
  });
  header.appendChild(colorBtnDoc);

  header.appendChild(actionsEl);
  let docClickTimer: ReturnType<typeof setTimeout> | null = null;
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
  div.appendChild(header);

  applyItemColors(header, doc.bg_color, doc.text_color, "document");
  paintItemStyle(header, parseItemStyle(doc.style_json));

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

// --- Menu a tendina "+" delle sezioni: chiusura globale ---
export function closeAddMenus(): void {
  document
    .querySelectorAll<HTMLElement>(".section-add-menu.open")
    .forEach((m) => m.classList.remove("open"));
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
