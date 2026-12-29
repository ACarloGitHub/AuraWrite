import { invoke } from "@tauri-apps/api/core";
import { applyTemplate, createProject } from "../database/db";
import type { Project, Section, Document } from "../types/database";
import { customTemplate } from "./custom";
import { bookTemplate } from "./book";
import { chefTemplate, chefTemplateBMultibranch } from "./chef";
import { legalTemplate } from "./legal";
import { notesTemplate } from "./notes";
import { articleTemplate } from "./article";
import { thesisTemplate } from "./thesis";
import { doctorTemplate } from "./doctor";
import { studentTemplate } from "./student";
import { teacherTemplate } from "./teacher";
import type {
  Template,
  TemplateSectionSpec,
  TemplateEntityTypeSpec,
  TemplateStyleSpec,
} from "./_types";

// Fixed palette of 12 harmonious bg+text color combinations
const PROJECT_COLORS: Array<{ bg: string; text: string }> = [
  { bg: "#093150", text: "#93999e" },  // blu chiaro
  { bg: "#442d08", text: "#ffd1c3" },  // arancione caldo
  { bg: "#05420a", text: "#c2d1c3" },  // verde
  { bg: "#560463", text: "#8f8a96" },  // viola
  { bg: "#c49600", text: "#e0e0e0" },  // giallo
  { bg: "#8a0519", text: "#797979" },  // rosso
  { bg: "#03c9bf", text: "#000000" },  // teal
  { bg: "#3f009e", text: "#cfc9ec" },  // indaco
  { bg: "#fc1900", text: "#000000" },  // arancione bruno
  { bg: "#76dd00", text: "#fafafa" },  // verde chiaro
  { bg: "#00aaf8", text: "#ffffff" },  // azzurro
  { bg: "#fd0054", text: "#ffffff" },  // rosa
];

/** Return a random harmonious bg+text color pair for a new project. */
export function randomProjectColors(): { bg_color: string; text_color: string } {
  const pair = PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)];
  return { bg_color: pair.bg, text_color: pair.text };
}

/**
 * Registry of all available templates (top-level, for the dropdown).
 * Chef B is NOT listed here — it's accessed via the variant picker.
 */
export const ALL_TEMPLATES: Template[] = [
  customTemplate,
  bookTemplate,
  chefTemplate,
  legalTemplate,
  notesTemplate,
  articleTemplate,
  thesisTemplate,
  doctorTemplate,
  studentTemplate,
  teacherTemplate,
];

export function getTemplate(type: string): Template | null {
  return ALL_TEMPLATES.find((t) => t.type === type) || null;
}

/**
 * The template object for a project choice: the template type, plus the Chef
 * variant when B was picked (Chef is the only template with two shapes).
 *
 * One road on purpose: `createProjectFromTemplate` (which variant did the user
 * choose?) and the style lookup (which styles belong to this project?) used to
 * decide separately. Known limit, left in place: a Chef B project stores
 * `template_type: "chef"` - the variant is not part of the type - so a lookup
 * by type alone resolves variant A. The two share their styles today (B is A
 * with different sections); if they ever diverge, the variant has to be stored
 * first.
 */
export function resolveTemplate(type: string, chefVariant?: "a" | "b"): Template | null {
  const template = getTemplate(type);
  if (!template) return null;
  if (template.type === "chef" && chefVariant === "b") return chefTemplateBMultibranch;
  return template;
}

export function listTemplates(): Template[] {
  return ALL_TEMPLATES;
}

function styleNameOf(
  section: Section,
  project: Project,
  document: Pick<Document, "selected_style"> | null | undefined,
  template: Template
): string | undefined {
  return (
    document?.selected_style ||
    section.selected_style ||
    project.selected_style ||
    template.defaultStyleName ||
    undefined
  );
}

/**
 * Resolve the effective writing style fragment for a section/document.
 * Fallback chain: document.selected_style → section.selected_style →
 * project.selected_style → template defaultStyleName.
 * Returns the fragment text from the template's styles array, or undefined.
 */
export function resolveWritingStyleFragment(
  section: Section,
  project: Project,
  document?: Pick<Document, "selected_style"> | null
): string | undefined {
  const tpl = resolveTemplate(project.template_type || "");
  if (!tpl) return undefined;

  const styleName = styleNameOf(section, project, document, tpl);
  if (!styleName) return undefined;

  const styleSpec = tpl.styles.find((s) => s.name === styleName);
  return styleSpec?.fragment;
}

/**
 * Convert the in-memory template tree to the JSON spec expected by the
 * Rust `apply_template` command. The Rust side is a thin pass-through;
 * conversion happens here so the templates files stay clean.
 */
function templateToSpec(
  template: Template,
  sections: TemplateSectionSpec[]
) {
  return {
    template_type: template.type,
    display_name: template.displayName,
    icon: template.icon,
    description: template.description,
    sections: sections.map(sectionToSpec),
    entity_types: template.entityTypes.map(entityTypeToSpec),
    suggestions_prompt: template.prompts.suggestions,
    chat_prompt: template.prompts.chat,
  };
}

function sectionToSpec(s: TemplateSectionSpec): unknown {
  return {
    name: s.name,
    children: s.children ? s.children.map(sectionToSpec) : [],
    tutorial: s.tutorial || null,
    documents: s.documents || [],
  };
}

function entityTypeToSpec(e: TemplateEntityTypeSpec): unknown {
  return {
    name: e.name,
    icon: e.icon || null,
    color: e.color || null,
    fields: e.fields.map((f) => ({
      name: f.name,
      type: f.type,
      required: f.required || false,
      enum_values: f.enum_values || null,
      note: f.note || null,
    })),
  };
}

function stripSectionDocuments(s: TemplateSectionSpec): TemplateSectionSpec {
  return {
    ...s,
    documents: [],
    tutorial: undefined,
    children: s.children ? s.children.map(stripSectionDocuments) : undefined,
  };
}

function stripDocumentsFromSections(sections: TemplateSectionSpec[]): TemplateSectionSpec[] {
  return sections.map(stripSectionDocuments);
}

function newProjectId(): string {
  return "proj-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

function sectionsSpecFor(
  template: Template,
  createSections?: boolean,
  createDocuments?: boolean
): TemplateSectionSpec[] {
  if (createSections === false) return [];
  if (createDocuments === false) return stripDocumentsFromSections(template.sections);
  return template.sections;
}

function projectForTemplate(
  projectId: string,
  name: string,
  template: Template,
  selectedStyle: string | undefined,
  colors: { bg_color: string; text_color: string },
  now: number
): Project {
  return {
    id: projectId,
    name,
    type: "generic", // legacy field
    template_type: template.type,
    description: undefined,
    bg_color: colors.bg_color,
    text_color: colors.text_color,
    suggestions_prompt_override: undefined,
    chat_prompt_override: undefined,
    selected_style: selectedStyle || template.defaultStyleName || undefined,
    created_at: now,
    updated_at: now,
  };
}

/**
 * High-level: create a project and apply the given template in one shot.
 * Returns the project + its sections.
 */
export async function createProjectFromTemplate(opts: {
  name: string;
  templateType: string;
  chefVariant?: "a" | "b";
  selectedStyle?: string;
  createSections?: boolean;
  createDocuments?: boolean;
}): Promise<{ project: Project; sections: Section[] }> {
  const effectiveTemplate = resolveTemplate(opts.templateType, opts.chefVariant);
  if (!effectiveTemplate) throw new Error(`Unknown template: ${opts.templateType}`);

  // 1) Create the project (no sections, no entity types yet).
  const projectId = newProjectId();
  const now = Date.now();
  const colors = randomProjectColors();
  const project: Project = projectForTemplate(
    projectId,
    opts.name,
    effectiveTemplate,
    opts.selectedStyle,
    colors,
    now
  );
  await createProject(project);

  // 2) Apply the template (entity types + sections + documents + template_type).
  // Note: the Rust side sets template_type again. We pass it through to make
  // the operation atomic (all-or-nothing).
  const sectionsSpec = sectionsSpecFor(effectiveTemplate, opts.createSections, opts.createDocuments);
  const spec = templateToSpec(effectiveTemplate, sectionsSpec);
  await applyTemplate(projectId, spec);

  // 3) Store the project's style again: apply_template resets selected_style
  // in the database, so a chosen style (including the template default) has
  // to be written back after the template is applied.
  if (project.selected_style) {
    const updated = { ...project, updated_at: Date.now() };
    await invoke("db_update_project", { project: updated });
  }

  // 4) Load sections so the caller can render immediately.
  const sections = await invoke<Section[]>("db_get_sections", { projectId });

  return { project, sections };
}

export type { Template, TemplateStyleSpec };
