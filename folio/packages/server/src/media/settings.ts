// What the media modules need from the config (PLAN 13.6, 15.4): the data folders and the upload limits.
// api/media.ts sets them when the app is built. Code that runs without the app (the CLI, the demo seed) reads the
// environment the first time it needs them.
import { loadConfig, type Config } from '../config.js';
import { silentLogger, type Logger } from '../log.js';
import { dataPaths } from '../paths.js';

export interface MediaSettings {
  /** The data volume (statfs for the free space check). */
  dataDir: string;
  /** `<data>/uploads`: originals and sizes. */
  uploadsDir: string;
  /** `<data>/tmp`: multer writes uploads here first. */
  tmpDir: string;
  /** FOLIO_UPLOAD_MAX_MB. */
  uploadMaxMb: number;
  /** FOLIO_IMAGE_MAX_PIXELS, sharp's limitInputPixels. */
  imageMaxPixels: number;
  /** FOLIO_MIN_FREE_MB: uploads are refused with 507 below this. */
  minFreeMb: number;
  log: Logger;
}

let current: MediaSettings | null = null;

function build(config: Config, log: Logger): MediaSettings {
  const paths = dataPaths(config.dataDir);
  return {
    dataDir: config.dataDir,
    uploadsDir: paths.uploads,
    tmpDir: paths.tmp,
    uploadMaxMb: config.uploadMaxMb,
    imageMaxPixels: config.imageMaxPixels,
    minFreeMb: config.minFreeMb,
    log: log.child({ area: 'media' }),
  };
}

export function configureMedia(opts: { config: Config; log?: Logger }): void {
  current = build(opts.config, opts.log ?? silentLogger());
}

/** The settings configureMedia set, else the ones of the environment (FOLIO_DATA_DIR and the limits). */
export function mediaSettings(): MediaSettings {
  current ??= build(loadConfig(process.env), silentLogger());
  return current;
}
