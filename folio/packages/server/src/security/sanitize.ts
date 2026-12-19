// The `post` sanitize policy (PLAN 4.8 rule 6) for html blocks saved without unfiltered_html, pasted HTML and
// machine-translated HTML, and api.sanitize for plugins.
import sanitizeHtml from 'sanitize-html';

export type SanitizePolicy = sanitizeHtml.IOptions;

const CLASS_RE = /^[a-z0-9 _-]{0,100}$/;

/**
 * A path on this site: one leading slash, then no slash or backslash (`//host` and `/\host` are other sites).
 * Browsers drop tabs and line breaks inside a URL, so control characters and spaces are removed before the check.
 */
function isSiteRelative(src: string | undefined): boolean {
  return src !== undefined && /^\/(?![/\\])/.test(src.replace(/[\u0000-\u0020]+/g, ''));
}

const POST_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a',
  'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th',
  'td', 'span', 'div', 'small', 'mark', 'abbr', 'cite', 'q', 'dl', 'dt', 'dd',
];

/**
 * The `post` policy: the tags and attributes of 4.8, http/https/mailto/tel and relative URLs, no style. An image
 * keeps only a site-relative `src` (`/uploads/...`): readers' browsers load no image from another site (4.5), and an
 * `<img>` left without a `src` is dropped.
 */
export const POST_POLICY: SanitizePolicy = {
  allowedTags: POST_TAGS,
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel', 'class'],
    img: ['src', 'alt', 'width', 'height', 'loading', 'class'],
    th: ['colspan', 'rowspan', 'scope', 'class'],
    td: ['colspan', 'rowspan', 'scope', 'class'],
    abbr: ['title', 'class'],
    '*': ['class'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: [] },
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  allowedStyles: {},
  allowVulnerableTags: false,
  disallowedTagsMode: 'discard',
  exclusiveFilter: (frame) => frame.tag === 'img' && !isSiteRelative(frame.attribs['src']),
  transformTags: {
    a: (tagName, attribs) => {
      const out: Record<string, string> = { ...attribs };
      if (out['target'] !== undefined && out['target'] !== '_blank') delete out['target'];
      if (out['target'] === '_blank') {
        const rel = new Set((out['rel'] ?? '').split(/\s+/).filter(Boolean));
        rel.add('noopener');
        rel.add('noreferrer');
        out['rel'] = [...rel].join(' ');
      }
      return { tagName, attribs: out };
    },
  },
};

function withClassFilter(policy: SanitizePolicy): SanitizePolicy {
  const transform = policy.transformTags ?? {};
  return {
    ...policy,
    transformTags: {
      ...transform,
      '*': (tagName, attribs) => {
        const out: Record<string, string> = { ...attribs };
        if (out['class'] !== undefined && !CLASS_RE.test(out['class'])) delete out['class'];
        return { tagName, attribs: out };
      },
    },
  };
}

/** Sanitizes HTML with the `post` policy or a plugin's own options. */
export function sanitize(html: string, policy: 'post' | SanitizePolicy = 'post'): string {
  if (policy !== 'post') return sanitizeHtml(html, policy);
  // sanitize-html runs '*' before the tag's own transform, so classes are checked in a first pass.
  return sanitizeHtml(sanitizeHtml(html, withClassFilter({ ...POST_POLICY, transformTags: {} })), POST_POLICY);
}
