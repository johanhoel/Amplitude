// One link per embed provider, as a visitor would paste it (PLAN 4.5). The Google Maps value is a made-up `pb`
// in the shape the "Embed a map" dialog hands out.
import type { EmbedProvider } from '@folio/shared/util';

export interface EmbedSample {
  provider: EmbedProvider;
  url: string;
  /** The button label of the placeholder. */
  load: 'Load video' | 'Load audio' | 'Load map';
}

export const YOUTUBE_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
export const OSM_URL = 'https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=16/59.3293/18.0686';

export const EMBED_SAMPLES: readonly EmbedSample[] = [
  { provider: 'youtube', url: YOUTUBE_URL, load: 'Load video' },
  { provider: 'openstreetmap', url: OSM_URL, load: 'Load map' },
  { provider: 'vimeo', url: 'https://vimeo.com/76979871', load: 'Load video' },
  { provider: 'spotify', url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', load: 'Load audio' },
  { provider: 'soundcloud', url: 'https://soundcloud.com/folio-test/river-song', load: 'Load audio' },
  {
    provider: 'google-maps',
    url:
      'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2035.1!2d18.0686!3d59.3293!2m3!1f0!2f0!3f0!3m2!1i1024' +
      '!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2sBirch!5e0!3m2!1sen!2sse!4v1700000000000',
    load: 'Load map',
  },
];
