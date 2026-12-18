// Folio click-to-load embeds (PLAN 4.5, 14.9). Until the visitor presses the load button, the frame address is
// only in data-folio-embed-src, so nothing is requested from the provider. The click puts the iframe where the
// placeholder was and moves focus to it. The button is a real <button>, so Enter and Space work too.
(function () {
  'use strict';
  var ORIGINS = [
    'https://www.youtube-nocookie.com',
    'https://player.vimeo.com',
    'https://open.spotify.com',
    'https://w.soundcloud.com',
    'https://www.openstreetmap.org',
    'https://www.google.com',
  ];

  function allowed(src) {
    try {
      var url = new URL(src);
      return url.protocol === 'https:' && ORIGINS.indexOf(url.origin) !== -1 && src.indexOf(url.origin + '/') === 0;
    } catch (_e) {
      return false;
    }
  }

  function load(placeholder) {
    var src = placeholder.getAttribute('data-folio-embed-src') || '';
    if (!placeholder.isConnected || !allowed(src)) return null;
    var frame = document.createElement('iframe');
    frame.title = placeholder.getAttribute('data-folio-embed-title') || '';
    frame.setAttribute('loading', 'lazy');
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    frame.setAttribute('allow', 'encrypted-media; picture-in-picture; fullscreen');
    frame.src = src;
    placeholder.replaceWith(frame);
    return frame;
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    var button = target.closest('[data-folio-embed-load]');
    var placeholder = button && button.closest('[data-folio-embed-src]');
    if (!placeholder) return;
    event.preventDefault();
    var frame = load(placeholder);
    if (frame) frame.focus();
  });
})();
