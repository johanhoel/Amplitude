// Limits of template files (PLAN 10.6, 10.7). Each template's doc also keeps the document limits of 4.1 (LIMITS
// in @folio/shared/schema), which import checks with parseDocument.

export const TEMPLATE_LIMITS = {
  fileBytes: 5 * 1024 * 1024,      // one template, pattern, part, starter or export file
  templatesPerFile: 200,           // entries in one TemplateFile
  thumbnailBytes: 200 * 1024,      // a thumbnail in a TemplateFile, decoded
  thumbnailWidth: 640,             // thumbnails are re-encoded by sharp to a JPEG this wide
  artMaxWidth: 1920,               // $media art is rasterized at its own width, at most this
} as const;
