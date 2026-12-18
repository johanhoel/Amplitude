import type { Media, MediaKind } from '@folio/shared/hooks';
import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

/** What SchemaForm passes to a media picker (the media field of 9.5). */
export interface MediaPickerProps {
  open: boolean;
  onClose(): void;
  /** The chosen items; one unless `multiple`. */
  onSelect(media: Media[]): void;
  accept?: readonly MediaKind[];
  multiple?: boolean;
  /** The dialog title. */
  title?: string;
}

/** Things SchemaForm needs from the screen it is on. Every part is optional. */
export interface FieldServices {
  /**
   * The base of `{route}` option sources and `static` loads: '/ext/<plugin>' on a plugin page (9.8). Paths are
   * under /api/v1. Default '' (the route is used as given).
   */
  routeBase?: string;
  /** The media picker the media field opens; default the small library dialog of the UI kit. */
  MediaPicker?: ComponentType<MediaPickerProps>;
}

const ServicesContext = createContext<FieldServices>({});

export function FieldServicesProvider({ value, children }: { value: FieldServices; children: ReactNode }) {
  return <ServicesContext value={value}>{children}</ServicesContext>;
}

export function useFieldServices(): FieldServices {
  return useContext(ServicesContext);
}
