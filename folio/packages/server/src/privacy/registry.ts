// The privacy registry (PLAN 9.11, D64, 3.5): exporters and erasers per owner, by email. Core runs the registered
// list after the `privacy.exporters` or `privacy.erasers` filter, one entry at a time, page by page.
import type { EraserDef, ExporterDef, PrivacyGroup, PrivacyPageCtx } from '@folio/plugin-api';

export type { EraserDef, ExporterDef, PrivacyGroup, PrivacyPageCtx };

export type RegisteredExporter = ExporterDef & { owner: string };
export type RegisteredEraser = EraserDef & { owner: string };

/** Each exporter or eraser call gets 10 s (9.11). */
export const PRIVACY_CALL_MS = 10_000;

const exporterMap = new Map<string, RegisteredExporter>();
const eraserMap = new Map<string, RegisteredEraser>();

function checkId(id: string, owner: string): void {
  if (!id.startsWith(`${owner}.`) || id.length <= owner.length + 1) {
    throw new Error(`Privacy entry id "${id}" must be "${owner}.<name>"`);
  }
}

export function registerExporter(d: RegisteredExporter): void {
  checkId(d.id, d.owner);
  exporterMap.set(d.id, d);
}

export function registerEraser(d: RegisteredEraser): void {
  checkId(d.id, d.owner);
  eraserMap.set(d.id, d);
}

/** The registered exporters in registration order. */
export function exporters(): RegisteredExporter[] {
  return [...exporterMap.values()];
}

/** The registered erasers in registration order. */
export function erasers(): RegisteredEraser[] {
  return [...eraserMap.values()];
}

/** Registrations end on deactivate (9.4). */
export function unregisterOwner(owner: string): void {
  for (const [id, d] of exporterMap) if (d.owner === owner) exporterMap.delete(id);
  for (const [id, d] of eraserMap) if (d.owner === owner) eraserMap.delete(id);
}

/** Forgets every registration (tests). */
export function resetPrivacyRegistry(): void {
  exporterMap.clear();
  eraserMap.clear();
}
