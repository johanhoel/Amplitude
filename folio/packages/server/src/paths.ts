// Where Folio's files live (PLAN 3.1): the read-only install (the folio/ folder in a checkout, /app in the image)
// and the data volume.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folio/ folder in a checkout, /app in the image. This file sits in packages/server/{src,dist}/. */
export const appRoot = fileURLToPath(new URL('../../../', import.meta.url));

const serverRoot = join(appRoot, 'packages', 'server');

/** Read-only files that ship with Folio. */
export const appPaths = {
  root: appRoot,
  packageJson: join(appRoot, 'package.json'),
  versionFile: join(appRoot, 'version.json'),
  locales: join(appRoot, 'locales'),
  themes: join(appRoot, 'themes'),
  plugins: join(appRoot, 'plugins'),
  templates: join(appRoot, 'templates'),
  adminDist: join(appRoot, 'packages', 'admin', 'dist'),
  sharedCss: join(appRoot, 'packages', 'shared', 'css'),
  serverStatic: join(serverRoot, 'static'),
  /**
   * The sha256 of every merged core migration, written by `scripts/check-migrations.mjs --add-checksums` (5.2).
   * It stays next to the sources, which the image keeps (15.2).
   */
  dbChecksums: join(serverRoot, 'src', 'db', 'checksums.json'),
  /** The core migration sources, hashed when checksums.json has no entry for one. */
  migrationSources: join(serverRoot, 'src', 'db', 'migrations'),
  /** The install wizard's nunjucks views (13.2). */
  installViews: join(serverRoot, 'src', 'install', 'views'),
} as const;

/** The data volume layout of PLAN 3.1. */
export interface DataPaths {
  root: string;
  db: string;
  uploads: string;
  uploadsTrash: string;
  backups: string;
  themes: string;
  plugins: string;
  pluginsStaging: string;
  pluginsTrash: string;
  pluginData: string;
  restorePending: string;
  tmp: string;
  update: string;
  privacy: string;
  import: string;
  exports: string;
  safeModeFile: string;
  setupCodeFile: string;
}

export function dataPaths(dataDir: string): DataPaths {
  return {
    root: dataDir,
    db: join(dataDir, 'folio.sqlite'),
    uploads: join(dataDir, 'uploads'),
    uploadsTrash: join(dataDir, 'uploads', '.trash'),
    backups: join(dataDir, 'backups'),
    themes: join(dataDir, 'themes'),
    plugins: join(dataDir, 'plugins'),
    pluginsStaging: join(dataDir, 'plugins', '.staging'),
    pluginsTrash: join(dataDir, 'plugins', '.trash'),
    pluginData: join(dataDir, 'plugin-data'),
    restorePending: join(dataDir, 'restore-pending'),
    tmp: join(dataDir, 'tmp'),
    update: join(dataDir, 'update'),
    privacy: join(dataDir, 'privacy'),
    import: join(dataDir, 'import'),
    exports: join(dataDir, 'exports'),
    safeModeFile: join(dataDir, 'safe-mode'),
    setupCodeFile: join(dataDir, 'setup-code.txt'),
  };
}

/** The folders index.ts creates at start (15.5 step 1), in order; `privacy` gets mode 700. */
export function dataFolders(paths: DataPaths): string[] {
  return [
    paths.uploads,
    paths.uploadsTrash,
    paths.backups,
    paths.themes,
    paths.plugins,
    paths.pluginsStaging,
    paths.pluginsTrash,
    paths.pluginData,
    paths.restorePending,
    paths.tmp,
    paths.update,
    paths.privacy,
    paths.import,
    paths.exports,
  ];
}

/**
 * Masks the group and other write bits of the files and folders this process creates, and keeps any stricter
 * mask it was started with. `docker exec` starts a process with umask 0000 on some runtimes, so `folio demo` once
 * made world-writable folders and files under uploads/; the server, started by the image, has 0022 already.
 * Answers the mask now in force.
 */
export function restrictUmask(): number {
  const before = process.umask(0o022);
  const mask = before | 0o022;
  process.umask(mask);
  return mask;
}
