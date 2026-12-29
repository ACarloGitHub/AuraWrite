// updates.ts - Check for new AuraWrite releases and notify the user
//
// This is a privacy-respecting, opt-in-able check that runs once at
// app startup. It calls the Tauri command `check_for_updates`, which
// does a single GET to api.github.com (the user's IP is visible to
// GitHub, nothing else). The user can disable this in Preferences.

import { invoke } from "@tauri-apps/api/core";
import { open as openBrowser } from "@tauri-apps/plugin-shell";
import { showInfoToast } from "./error-boundary";

const LAST_CHECK_KEY = "aurawrite-last-update-check";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
const LAST_LLAMACPP_CHECK_KEY = "aurawrite-last-llamacpp-update-check";
const LLAMACPP_UPDATE_INFO_KEY = "aurawrite-llamacpp-update-info";

export interface LlamaCppUpdateInfo {
  latest_tag: string;
  url: string;
  published_at: string;
  pinned_version: string;
  newer: boolean;
}

export interface ReleaseInfo {
  version: string;
  tag: string;
  url: string;
  body: string;
  published_at: string;
  prerelease: boolean;
}

interface Preferences {
  updatesCheckEnabled?: boolean;
  [key: string]: unknown;
}

function getPreferences(): Preferences {
  try {
    const raw = localStorage.getItem("aurawrite-preferences");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Returns true if the user has opted into update checks.
 * Default: true (opt-out rather than opt-in, since the check is
 * silent on failure and uses no personal data).
 */
export function isUpdateCheckEnabled(): boolean {
  return getPreferences().updatesCheckEnabled !== false;
}

function checkedRecently(key: string): boolean {
  const last = Number(localStorage.getItem(key) ?? "0");
  return Boolean(last && Date.now() - last < CHECK_INTERVAL_MS);
}

function markChecked(key: string): void {
  localStorage.setItem(key, String(Date.now()));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Manually trigger an update check (e.g. from a menu item).
 * Bypasses the 24h cache and always shows the result.
 */
export async function checkForUpdatesNow(): Promise<void> {
  try {
    const release = await invoke<ReleaseInfo | null>("check_for_updates");
    if (release) {
      showUpdateAvailableToast(release);
    } else {
      showInfoToast("AuraWrite is up to date.", 3000);
    }
  } catch (error) {
    console.warn("[updates] check failed:", error);
    showInfoToast("Could not check for updates (offline?).", 3000);
  }
}

/**
 * Called once at app startup. Honors the user's preference and
 * rate-limits to once per 24h via localStorage.
 */
export async function checkForUpdatesOnStartup(): Promise<void> {
  if (!isUpdateCheckEnabled()) {
    console.log("[updates] check disabled in preferences, skipping");
    return;
  }

  if (checkedRecently(LAST_CHECK_KEY)) {
    console.log("[updates] already checked in the last 24h, skipping");
    return;
  }

  // Wait 5s after startup so we don't slow down app launch
  await delay(5000);

  try {
    const release = await invoke<ReleaseInfo | null>("check_for_updates");
    markChecked(LAST_CHECK_KEY);
    if (release) {
      console.log(
        `[updates] new release available: ${release.version} (${release.url})`
      );
      showUpdateAvailableToast(release);
    } else {
      console.log("[updates] up to date");
    }
  } catch (error) {
    // Silent failure: no toast, no error boundary
    console.warn("[updates] check failed (network offline?):", error);
  }
}

function cacheLlamaCppUpdate(info: LlamaCppUpdateInfo | null): void {
  if (info && info.newer) {
    localStorage.setItem(LLAMACPP_UPDATE_INFO_KEY, JSON.stringify(info));
    console.log(
      `[updates] newer llama.cpp available upstream: ${info.latest_tag} (pinned ${info.pinned_version})`
    );
  } else {
    localStorage.removeItem(LLAMACPP_UPDATE_INFO_KEY);
  }
}

/**
 * Daily check of upstream llama.cpp releases (same opt-out and 24h cadence as
 * the app update check). The result is cached for the Local Models tab; no
 * toast is shown for this internal runtime.
 */
export async function checkLlamaCppUpdateOnStartup(): Promise<void> {
  if (!isUpdateCheckEnabled()) return;

  if (checkedRecently(LAST_LLAMACPP_CHECK_KEY)) return;

  // Stagger after the app update check so they do not hit GitHub together.
  await delay(6500);

  try {
    const info = await invoke<LlamaCppUpdateInfo | null>("check_llamacpp_update");
    markChecked(LAST_LLAMACPP_CHECK_KEY);
    cacheLlamaCppUpdate(info);
  } catch (error) {
    console.warn("[updates] llama.cpp check failed:", error);
  }
}

export function getCachedLlamaCppUpdate(): LlamaCppUpdateInfo | null {
  try {
    const raw = localStorage.getItem(LLAMACPP_UPDATE_INFO_KEY);
    if (!raw) return null;
    const info = JSON.parse(raw) as LlamaCppUpdateInfo;
    return info && info.newer ? info : null;
  } catch {
    return null;
  }
}

function releaseToastMessage(release: ReleaseInfo): string {
  const isPrerelease = release.prerelease ? " (pre-release)" : "";
  return `🆕 AuraWrite v${release.version}${isPrerelease} is available. Click to open the release page.`;
}

function openReleasePage(url: string): void {
  openBrowser(url).catch((e: unknown) => {
    console.error("[updates] failed to open browser:", e);
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

function addedToast(before: Element[]): HTMLElement | null {
  const container = document.getElementById("error-toast-container");
  if (!container) return null;
  const added = Array.from(container.children).find((child) => !before.includes(child));
  return (added as HTMLElement | undefined) ?? null;
}

function attachReleaseLink(toast: HTMLElement, url: string): void {
  toast.style.cursor = "pointer";
  toast.title = url;
  toast.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (target?.closest?.(".error-toast-close")) return;
    openReleasePage(url);
  });
}

function showUpdateAvailableToast(release: ReleaseInfo): void {
  const before = Array.from(document.getElementById("error-toast-container")?.children ?? []);
  showInfoToast(releaseToastMessage(release), 12000);
  const toast = addedToast(before);

  // Make the toast itself clickable. The toast is rendered with a close
  // button; we attach to the toast root instead and leave the close button
  // alone.
  setTimeout(() => {
    if (toast && toast.isConnected) attachReleaseLink(toast, release.url);
  }, 50);
}
