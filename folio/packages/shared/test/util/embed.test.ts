// parseEmbedUrl and buildEmbed (PLAN 4.5, 14.9): every provider, the map URLs, and links that must be refused.
import { describe, expect, it } from 'vitest';
import {
  EMBED_FRAME_ORIGINS,
  EMBED_PROVIDERS,
  EMBED_PROVIDER_MEDIA,
  EMBED_PROVIDER_NAMES,
  buildEmbed,
  extractIframeSrc,
  isEmbedProvider,
  parseEmbedUrl,
  type EmbedInfo,
} from '@folio/shared/util';

const YT = 'dQw4w9WgXcQ';
const SPOTIFY_ID = '4uLU6hMCjMI75M1A2tKUQC';
const PB =
  '!1m18!1m12!1m3!1d4071.3!2d18.0686!3d59.3293!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x465f9d5f1c1b0a7d%3A0x7d0b0f1e2e3c4b5a!2sStockholm!5e0!3m2!1ssv!2sse!4v1700000000000!5m2!1ssv!2sse';

function parsed(url: string): EmbedInfo {
  const info = parseEmbedUrl(url);
  expect(info, url).not.toBeNull();
  return info as EmbedInfo;
}

describe('YouTube', () => {
  const expected = {
    provider: 'youtube',
    embedId: YT,
    src: `https://www.youtube-nocookie.com/embed/${YT}`,
    url: `https://www.youtube.com/watch?v=${YT}`,
    aspect: '16/9',
  };

  it('reads watch, short, embed, live and nocookie links and keeps only the id', () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${YT}`,
      `https://youtube.com/watch?v=${YT}&t=42s`,
      `https://m.youtube.com/watch?feature=share&v=${YT}&list=PLx`,
      `https://music.youtube.com/watch?v=${YT}`,
      `https://youtu.be/${YT}?si=abc&t=42`,
      `http://www.youtube.com/embed/${YT}?autoplay=1&mute=1`,
      `https://www.youtube.com/live/${YT}`,
      `https://www.youtube.com/v/${YT}`,
      `https://www.youtube-nocookie.com/embed/${YT}`,
      `  https://www.youtube.com/watch?v=${YT}\n`,
    ]) {
      expect(parseEmbedUrl(url), url).toEqual(expected);
    }
  });

  it('suggests a portrait frame for Shorts', () => {
    expect(parsed(`https://www.youtube.com/shorts/${YT}`)).toEqual({ ...expected, aspect: '9/16' });
  });

  it('refuses playlists, channels, malformed ids and lookalike hosts', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=short',
      `https://www.youtube.com/watch?v=${YT}x`,
      `https://www.youtube.com/watch?v=${YT}"onload="alert(1)`,
      'https://www.youtube.com/playlist?list=PL0123456789',
      'https://www.youtube.com/embed/videoseries?list=PL0123456789',
      'https://youtu.be/videoseries',
      'https://www.youtube.com/@channel',
      `https://www.youtube.com/watch/${YT}`,
      `https://youtu.be/${YT}/extra`,
      `https://youtube.com.home.example.net/watch?v=${YT}`,
      `https://notyoutube.com/watch?v=${YT}`,
      `https://www.youtube.com:8443/watch?v=${YT}`,
      `https://user:pass@www.youtube.com/watch?v=${YT}`,
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });
});

describe('Vimeo', () => {
  it('reads video, channel, group, showcase and player links', () => {
    const expected = {
      provider: 'vimeo',
      embedId: '76979871',
      src: 'https://player.vimeo.com/video/76979871?dnt=1',
      url: 'https://vimeo.com/76979871',
      aspect: '16/9',
    };
    for (const url of [
      'https://vimeo.com/76979871',
      'https://www.vimeo.com/76979871?share=copy',
      'https://vimeo.com/channels/staffpicks/76979871',
      'https://vimeo.com/groups/shortfilms/videos/76979871',
      'https://vimeo.com/showcase/1234567/video/76979871',
      'https://player.vimeo.com/video/76979871?autoplay=1&color=ffffff',
    ]) {
      expect(parseEmbedUrl(url), url).toEqual(expected);
    }
  });

  it('keeps the hash of an unlisted video', () => {
    const expected = {
      provider: 'vimeo',
      embedId: '76979871/abcdef1234',
      src: 'https://player.vimeo.com/video/76979871?h=abcdef1234&dnt=1',
      url: 'https://vimeo.com/76979871/abcdef1234',
      aspect: '16/9',
    };
    expect(parseEmbedUrl('https://vimeo.com/76979871/abcdef1234')).toEqual(expected);
    expect(parseEmbedUrl('https://player.vimeo.com/video/76979871?h=abcdef1234')).toEqual(expected);
  });

  it('refuses profiles, channels and bad hashes', () => {
    for (const url of [
      'https://vimeo.com/someone',
      'https://vimeo.com/channels/staffpicks',
      'https://vimeo.com/76979871/notahash!',
      'https://player.vimeo.com/video/76979871?h=x%22onload',
      'https://vimeo.com/1234567890123',
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });
});

describe('Spotify', () => {
  it('reads track, album, playlist, episode, show and artist links', () => {
    for (const kind of ['track', 'album', 'playlist', 'episode', 'show', 'artist']) {
      expect(parseEmbedUrl(`https://open.spotify.com/${kind}/${SPOTIFY_ID}?si=abc`)).toEqual({
        provider: 'spotify',
        embedId: `${kind}/${SPOTIFY_ID}`,
        src: `https://open.spotify.com/embed/${kind}/${SPOTIFY_ID}`,
        url: `https://open.spotify.com/${kind}/${SPOTIFY_ID}`,
        aspect: '16/9',
      });
    }
    expect(parsed(`https://open.spotify.com/intl-de/track/${SPOTIFY_ID}`).embedId).toBe(`track/${SPOTIFY_ID}`);
    expect(parsed(`https://open.spotify.com/intl-pt-br/album/${SPOTIFY_ID}`).embedId).toBe(`album/${SPOTIFY_ID}`);
    expect(parsed(`https://open.spotify.com/embed/playlist/${SPOTIFY_ID}?utm_source=generator`).embedId).toBe(
      `playlist/${SPOTIFY_ID}`,
    );
  });

  it('refuses other kinds, short ids and other hosts', () => {
    for (const url of [
      `https://open.spotify.com/concert/${SPOTIFY_ID}`,
      'https://open.spotify.com/track/short',
      `https://spotify.com/track/${SPOTIFY_ID}`,
      `https://open.spotify.com/user/someone/playlist/${SPOTIFY_ID}`,
      `spotify:track:${SPOTIFY_ID}`,
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });
});

describe('SoundCloud', () => {
  it('reads tracks, sets, secret links and the player URL', () => {
    const track = 'https://soundcloud.com/forss/flickermood';
    expect(parseEmbedUrl(track)).toEqual({
      provider: 'soundcloud',
      embedId: 'forss/flickermood',
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(track)}`,
      url: track,
      aspect: '16/9',
    });
    expect(parsed('https://m.soundcloud.com/forss/sets/soulhack').embedId).toBe('forss/sets/soulhack');
    expect(parsed('https://soundcloud.com/forss/flickermood/s-AbC123').embedId).toBe('forss/flickermood/s-AbC123');
    expect(parsed('https://soundcloud.com/forss/flickermood?in=forss/sets/soulhack').embedId).toBe('forss/flickermood');
    expect(
      parsed('https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/forss/flickermood&color=%23ff5500').embedId,
    ).toBe('forss/flickermood');
  });

  it('refuses profiles, SoundCloud pages, short links and API URLs', () => {
    for (const url of [
      'https://soundcloud.com/forss',
      'https://soundcloud.com/forss/tracks',
      'https://soundcloud.com/forss/likes',
      'https://soundcloud.com/discover/sets/new',
      'https://soundcloud.com/search?q=x',
      'https://on.soundcloud.com/AbCdEf',
      'https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/293',
      `https://w.soundcloud.com/player/?url=${encodeURIComponent('https://w.soundcloud.com/player/?url=https://soundcloud.com/forss/flickermood')}`,
      'https://soundcloud.com/forss/flicker%22mood',
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });
});

describe('OpenStreetMap', () => {
  it('builds the embed from a #map fragment, pinned at its center', () => {
    const info = parsed('https://www.openstreetmap.org/#map=15/59.3293/18.0686');
    expect(info).toEqual({
      provider: 'openstreetmap',
      embedId: 'bbox=18.057614,59.323807,18.079586,59.334793&layer=mapnik&marker=59.3293,18.0686',
      src: 'https://www.openstreetmap.org/export/embed.html?bbox=18.057614,59.323807,18.079586,59.334793&layer=mapnik&marker=59.3293,18.0686',
      url: 'https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=15/59.3293/18.0686',
      aspect: '4/3',
    });
    expect(parsed('https://openstreetmap.org/node/123456#map=15/59.3293/18.0686&layers=C').embedId).toBe(info.embedId);
  });

  it('pins the mlat and mlon marker, with the view of the fragment or zoom 15', () => {
    const withView = parsed('https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=12/59.33/18.07');
    expect(withView.embedId).toBe('bbox=17.982109,59.286055,18.157891,59.373945&layer=mapnik&marker=59.3293,18.0686');
    const noView = parsed('https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686');
    expect(noView.embedId).toBe(parsed('https://www.openstreetmap.org/#map=15/59.3293/18.0686').embedId);
    const zoom = parsed('https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686&zoom=10');
    expect(zoom.url).toBe('https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=10/59.3293/18.0686');
  });

  it('keeps only bbox, layer and marker of an export URL', () => {
    const info = parsed(
      'https://www.openstreetmap.org/export/embed.html?bbox=18.0%2C59.3%2C18.1%2C59.4&layer=cyclosm&marker=59.35%2C18.05&x=%3Cscript%3E',
    );
    expect(info.embedId).toBe('bbox=18,59.3,18.1,59.4&layer=cyclosm&marker=59.35,18.05');
    expect(info.src).toBe('https://www.openstreetmap.org/export/embed.html?bbox=18,59.3,18.1,59.4&layer=cyclosm&marker=59.35,18.05');
    expect(info.url).toBe('https://www.openstreetmap.org/?mlat=59.35&mlon=18.05#map=13/59.35/18.05');
    const plain = parsed('https://www.openstreetmap.org/export/embed.html?bbox=18.0,59.3,18.1,59.4&layer=nope');
    expect(plain.embedId).toBe('bbox=18,59.3,18.1,59.4&layer=mapnik');
    expect(plain.url).toBe('https://www.openstreetmap.org/#map=13/59.35/18.05');
  });

  it('handles the southern and western hemispheres and wraps longitudes', () => {
    expect(parsed('https://www.openstreetmap.org/#map=10/-33.8688/151.2093').embedId).toBe(
      'bbox=150.857738,-34.044581,151.560863,-33.693019&layer=mapnik&marker=-33.8688,151.2093',
    );
    expect(parsed('https://www.openstreetmap.org/#map=10/40.7128/-74.006').embedId).toMatch(/&marker=40\.7128,-74\.006$/);
    expect(parsed('https://www.openstreetmap.org/#map=5/10/190').embedId).toMatch(/&marker=10,-170$/);
    expect(parsed('https://www.openstreetmap.org/#map=0/0/0').embedId).toBe('bbox=-180,-90,180,90&layer=mapnik&marker=0,0');
  });

  it('refuses views it cannot read', () => {
    for (const url of [
      'https://www.openstreetmap.org/',
      'https://www.openstreetmap.org/#map=21/59.3/18.0',
      'https://www.openstreetmap.org/#map=10/95/18',
      'https://www.openstreetmap.org/#map=10/abc/18',
      'https://www.openstreetmap.org/?mlat=x&mlon=18',
      'https://www.openstreetmap.org/?mlat=59.3&mlon=18&zoom=99',
      'https://www.openstreetmap.org/export/embed.html?bbox=1,2,3',
      'https://www.openstreetmap.org/export/embed.html?bbox=3,2,1,4',
      'https://www.openstreetmap.org/export/embed.html?bbox=a,b,c,d',
      'https://www.openstreetmap.org/export/embed.html?bbox=18,59,19,60&marker=1',
      'https://www.openstreetmap.org/export/embed.html',
      'https://openstreetmap.org.home.example.net/#map=15/59.3293/18.0686',
      'https://osm.org/#map=15/59.3293/18.0686',
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });
});

describe('Google Maps', () => {
  it('keeps the pb value of an embed URL and nothing else', () => {
    const expected = {
      provider: 'google-maps',
      embedId: PB,
      src: `https://www.google.com/maps/embed?pb=${PB}`,
      url: 'https://www.google.com/maps/search/?api=1&query=59.3293,18.0686',
      aspect: '4/3',
    };
    expect(parseEmbedUrl(`https://www.google.com/maps/embed?pb=${PB}`)).toEqual(expected);
    expect(parseEmbedUrl(`https://google.com/maps/embed?hl=sv&pb=${PB}&width=600`)).toEqual(expected);
    expect(parsed('https://www.google.com/maps/embed?pb=!1m2!1s0x0').url).toBe('https://www.google.com/maps/embed?pb=!1m2!1s0x0');
  });

  it('refuses every other Google Maps link', () => {
    for (const url of [
      'https://www.google.com/maps/place/Stockholm',
      'https://www.google.com/maps/@59.3293,18.0686,15z',
      'https://maps.google.com/maps?q=Stockholm&output=embed',
      'https://www.google.com/maps/embed/v1/place?key=abc&q=Stockholm',
      'https://www.google.com/maps/embed?pb=1m2',
      'https://www.google.com/maps/embed?pb=!1m2%2',
      'https://www.google.com/maps/embed?pb=!1m2&pb=!1m3',
      'https://www.google.com/maps/embed',
      'https://www.google.se/maps/embed?pb=!1m2',
      'https://www.google.com.home.example.net/maps/embed?pb=!1m2',
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
  });

  it('cannot carry quotes, brackets or spaces into the src', () => {
    const info = parsed('https://www.google.com/maps/embed?pb=!1m2!2s"><b>x</b> y');
    expect(info.src).toBe('https://www.google.com/maps/embed?pb=!1m2!2s%22%3E%3Cb%3Ex%3C/b%3E%20y');
    expect(parseEmbedUrl("https://www.google.com/maps/embed?pb=!1m2!2s'(x)")).toBeNull();
  });
});

describe('every result', () => {
  const urls = [
    `https://youtu.be/${YT}`,
    `https://www.youtube.com/shorts/${YT}`,
    'https://vimeo.com/76979871',
    'https://vimeo.com/76979871/abcdef1234',
    `https://open.spotify.com/episode/${SPOTIFY_ID}`,
    'https://soundcloud.com/forss/sets/soulhack/s-AbC123',
    'https://www.openstreetmap.org/#map=15/59.3293/18.0686',
    'https://www.openstreetmap.org/export/embed.html?bbox=18.0,59.3,18.1,59.4&layer=hot',
    `https://www.google.com/maps/embed?pb=${PB}`,
  ];

  it('has a frame src on one of the six CSP origins and an https provider page', () => {
    for (const url of urls) {
      const info = parsed(url);
      const src = new URL(info.src);
      expect(EMBED_FRAME_ORIGINS).toContain(src.origin);
      expect(info.src.startsWith(`${src.origin}/`)).toBe(true);
      expect(info.src).not.toMatch(/["'<>\s\\]/);
      expect(new URL(info.url).protocol).toBe('https:');
      expect(info.url).not.toMatch(/["'<>\s\\]/);
    }
  });

  it('is rebuilt the same from the stored provider and id', () => {
    for (const url of urls) {
      const info = parsed(url);
      expect(buildEmbed(info.provider, info.embedId), url).toEqual({ ...info, aspect: buildEmbed(info.provider, info.embedId)?.aspect });
      expect(buildEmbed(info.provider, info.embedId)?.src).toBe(info.src);
    }
  });

  it('reads its own provider page back to the same id', () => {
    // A Google Maps page link is a search, and an OpenStreetMap view without a marker comes back pinned.
    for (const url of urls.filter((u) => !u.includes('google') && !u.includes('layer=hot'))) {
      const info = parsed(url);
      expect(parsed(info.url).embedId, url).toBe(info.embedId);
    }
  });
});

describe('buildEmbed', () => {
  it('refuses stored values parseEmbedUrl could not have made', () => {
    for (const [provider, id] of [
      ['youtube', `${YT}?autoplay=1`],
      ['youtube', '../../../x'],
      ['youtube', ''],
      ['youtube', 'videoseries'],
      ['vimeo', '1/xyz'],
      ['vimeo', '76979871?h=1'],
      ['spotify', `track/${SPOTIFY_ID}/x`],
      ['spotify', `concert/${SPOTIFY_ID}`],
      ['soundcloud', 'forss/flickermood?x=1'],
      ['soundcloud', 'discover/sets/x'],
      ['soundcloud', 'forss/tracks'],
      ['openstreetmap', 'bbox=1,2,3,4&layer=mapnik&x=1'],
      ['openstreetmap', 'bbox=3,2,1,4&layer=mapnik'],
      ['openstreetmap', 'bbox=1,2,3,4&layer=evil'],
      ['openstreetmap', 'bbox=1,2,3,4&layer=mapnik&marker=95,1'],
      ['google-maps', '!1m2&q=1'],
      ['google-maps', '!1m2"onload'],
      ['google-maps', 'x'],
      ['evil', 'x'],
    ] as const) {
      expect(buildEmbed(provider, id), `${provider} ${id}`).toBeNull();
    }
  });
});

describe('extractIframeSrc', () => {
  it('reads the src of a pasted embed snippet', () => {
    const google = `<iframe src="https://www.google.com/maps/embed?pb=${PB}" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
    expect(parseEmbedUrl(extractIframeSrc(google) ?? '')?.embedId).toBe(PB);
    const osm =
      '<iframe width="425" height="350" src="https://www.openstreetmap.org/export/embed.html?bbox=18.0%2C59.3%2C18.1%2C59.4&amp;layer=mapnik&amp;marker=59.35%2C18.05" style="border: 1px solid black"></iframe>';
    expect(extractIframeSrc(osm)).toBe(
      'https://www.openstreetmap.org/export/embed.html?bbox=18.0%2C59.3%2C18.1%2C59.4&layer=mapnik&marker=59.35%2C18.05',
    );
    expect(parseEmbedUrl(extractIframeSrc(osm) ?? '')?.embedId).toBe('bbox=18,59.3,18.1,59.4&layer=mapnik&marker=59.35,18.05');
    expect(extractIframeSrc(`<IFRAME data-src="x" SRC='https://youtu.be/${YT}'>`)).toBe(`https://youtu.be/${YT}`);
  });

  it('gives null without an iframe src', () => {
    expect(extractIframeSrc('https://youtu.be/x')).toBeNull();
    expect(extractIframeSrc('<img src="x">')).toBeNull();
    expect(extractIframeSrc('<iframe data-src="x"></iframe>')).toBeNull();
    expect(extractIframeSrc('<iframe src=""></iframe>')).toBeNull();
  });
});

describe('inputs and constants', () => {
  it('refuses other schemes, missing schemes and oversized input', () => {
    for (const url of [
      `javascript:alert(1)//youtu.be/${YT}`,
      `//youtu.be/${YT}`,
      `youtu.be/${YT}`,
      `ftp://youtu.be/${YT}`,
      `data:text/html,https://youtu.be/${YT}`,
      `https://youtu.be/${YT}?${'x'.repeat(5000)}`,
      '',
      'not a url',
    ]) {
      expect(parseEmbedUrl(url), url).toBeNull();
    }
    expect(parseEmbedUrl(42 as unknown as string)).toBeNull();
  });

  it('names and sorts every provider', () => {
    expect(Object.keys(EMBED_PROVIDER_NAMES).sort()).toEqual([...EMBED_PROVIDERS].sort());
    expect(Object.keys(EMBED_PROVIDER_MEDIA).sort()).toEqual([...EMBED_PROVIDERS].sort());
    expect(EMBED_PROVIDER_MEDIA.spotify).toBe('audio');
    expect(EMBED_PROVIDER_MEDIA['google-maps']).toBe('map');
    expect(isEmbedProvider('openstreetmap')).toBe(true);
    expect(isEmbedProvider('flickr')).toBe(false);
  });
});
