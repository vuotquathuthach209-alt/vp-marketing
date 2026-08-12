import * as cheerio from 'cheerio';

const ALLOWED_TAGS = new Set([
  'p', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li',
  'blockquote', 'a', 'img', 'figure', 'figcaption', 'br', 'hr', 'code',
  'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'canvas',
  'form', 'input', 'button', 'textarea', 'select', 'option', 'link', 'meta', 'base',
]);
const SAFE_CLASSES = new Set(['article-cover', 'article-inline']);

function safeHttpsOrRelativeUrl(raw: unknown): string | null {
  const value = String(raw || '').trim();
  if (!value || value.startsWith('//')) return null;
  if (value.startsWith('/') && !value.startsWith('/\\')) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Sanitize a published article at the final public-render boundary. Historical
 * rows cannot be trusted merely because a publisher once claimed to sanitize
 * them, and draft generators may contain model-supplied raw HTML.
 */
export function sanitizePublishedHtml(raw: unknown): string {
  const $ = cheerio.load(String(raw || ''), null, false);

  $('*').each((_index, element) => {
    const node = element as any;
    const tag = String(node.tagName || node.name || '').toLowerCase();
    const wrapped = $(node);
    if (!tag) return;
    if (DROP_WITH_CONTENT.has(tag)) {
      wrapped.remove();
      return;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      wrapped.replaceWith(wrapped.contents());
      return;
    }

    const attributes = { ...(node.attribs || {}) } as Record<string, string>;
    for (const name of Object.keys(attributes)) wrapped.removeAttr(name);

    const classNames = String(attributes.class || '')
      .split(/\s+/)
      .filter((name) => SAFE_CLASSES.has(name));
    if (classNames.length) wrapped.attr('class', classNames.join(' '));

    if (tag === 'a') {
      const href = safeHttpsOrRelativeUrl(attributes.href);
      if (href) {
        wrapped.attr('href', href);
        if (/^https:\/\//i.test(href)) wrapped.attr('rel', 'noopener noreferrer');
      }
      if (attributes.title) wrapped.attr('title', String(attributes.title).slice(0, 300));
    }
    if (tag === 'img') {
      const src = safeHttpsOrRelativeUrl(attributes.src);
      if (!src) {
        wrapped.remove();
        return;
      }
      wrapped.attr('src', src);
      wrapped.attr('alt', String(attributes.alt || '').slice(0, 500));
      wrapped.attr('loading', attributes.loading === 'eager' ? 'eager' : 'lazy');
      if (/^\d{1,4}$/.test(String(attributes.width || ''))) wrapped.attr('width', attributes.width);
      if (/^\d{1,4}$/.test(String(attributes.height || ''))) wrapped.attr('height', attributes.height);
    }
    if ((tag === 'th' || tag === 'td') && /^\d{1,2}$/.test(String(attributes.colspan || ''))) {
      wrapped.attr('colspan', attributes.colspan);
    }
  });

  // Comments can retain unreviewed model/source text and have no public value.
  $.root().contents().each((_index, node) => {
    if ((node as any).type === 'comment') $(node as any).remove();
  });
  return $.html();
}

/** Safely embed already-serialized JSON inside an HTML script element. */
export function safeJsonLdScriptPayload(raw: unknown): string | null {
  try {
    const normalized = JSON.stringify(JSON.parse(String(raw || '')));
    return normalized
      .replace(/&/g, '\\u0026')
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  } catch {
    return null;
  }
}
