import DOMPurify from "isomorphic-dompurify";

export const ALLOWED_TAGS = ["p", "br", "strong", "em", "u", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "hr", "span", "div"];
export const ALLOWED_ATTR = ["href", "src", "alt", "title", "class", "target", "rel", "width", "height"];

/** Blog HTML sanitiser (used at write time; the storefront sanitises again at render time). */
export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|\/|#)/i });
}

/** Plain text only: strips every tag (reviews). */
export const stripHtml = (v: string): string => v.replace(/<[^>]*>/g, "").trim();
