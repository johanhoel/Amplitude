// The file types of uploads by extension (PLAN 13.6, 14.7): the core types `security/sniff.ts` recognizes, and SVG,
// which only a plugin upload type can bring in. `/uploads` answers with these Content-Types; any other extension
// (a plugin type) is served as application/octet-stream with `Content-Disposition: attachment`.

export const CORE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  ogv: 'video/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
};

/** Served types: the core ones and a plugin's sanitized SVG. */
export const SERVED_CONTENT_TYPES: Readonly<Record<string, string>> = { ...CORE_CONTENT_TYPES, svg: 'image/svg+xml' };

/**
 * Extensions and types no plugin upload type may add (13.6: HTML, JS and executables are refused), plus every core
 * extension, so a plugin cannot loosen core's check of a type core already handles.
 */
export const REFUSED_PLUGIN_EXTENSIONS: ReadonlySet<string> = new Set([
  ...Object.keys(CORE_CONTENT_TYPES),
  'htm', 'html', 'shtml', 'xht', 'xhtml', 'xml', 'xsl', 'xslt', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'json', 'wasm',
  'php', 'phtml', 'phar', 'cgi', 'pl', 'py', 'rb', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'com', 'exe', 'dll', 'msi',
  'scr', 'jar', 'vbs', 'wsf', 'hta', 'swf', 'app', 'apk', 'elf', 'so', 'dylib', 'bin', 'appcache', 'manifest',
]);

const REFUSED_PLUGIN_MIME_RE =
  /^(?:text\/html|application\/xhtml\+xml|application\/xml|text\/xml|(?:text|application)\/(?:x-)?(?:javascript|ecmascript)|application\/(?:x-)?(?:msdownload|executable|sh|httpd-php|php|wasm|java-archive))$/i;

export function refusedPluginMime(mime: string): boolean {
  return REFUSED_PLUGIN_MIME_RE.test(mime);
}
