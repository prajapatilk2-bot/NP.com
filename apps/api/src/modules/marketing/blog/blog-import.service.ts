import { Injectable, UnprocessableEntityException } from "@nestjs/common";

export interface ImportedPost {
  title: string; excerpt?: string; content: Record<string, unknown>; contentHtml: string; coverImage?: string; tags: string[];
  publishedAt?: Date; slug?: string; source: "markdown" | "wordpress" | "notion"; sourceUrl?: string;
}
type TT = Record<string, any>;

// unified & friends are ESM-only; the API compiles to CommonJS, so load them with a real dynamic import.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const esm = new Function("m", "return import(m)") as (m: string) => Promise<any>;

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const decode = (s: string) => s.replace(/&#8217;|&rsquo;/g, "’").replace(/&#8216;|&lsquo;/g, "‘").replace(/&#8220;|&ldquo;/g, "“").replace(/&#8221;|&rdquo;/g, "”").replace(/&#8211;/g, "–").replace(/&#038;|&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'");
const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const text = (t: string, marks?: TT[]): TT => ({ type: "text", text: t, ...(marks?.length ? { marks } : {}) });
const para = (content: TT[]): TT => ({ type: "paragraph", ...(content.length ? { content } : {}) });

/** mdast inline nodes -> TipTap inline nodes. */
function inline(nodes: TT[] = [], marks: TT[] = []): TT[] {
  const out: TT[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case "text": if (n.value) out.push(text(n.value, marks)); break;
      case "strong": out.push(...inline(n.children, [...marks, { type: "bold" }])); break;
      case "emphasis": out.push(...inline(n.children, [...marks, { type: "italic" }])); break;
      case "delete": out.push(...inline(n.children, [...marks, { type: "strike" }])); break;
      case "inlineCode": out.push(text(n.value, [...marks, { type: "code" }])); break;
      case "link": out.push(...inline(n.children, [...marks, { type: "link", attrs: { href: n.url } }])); break;
      case "image": out.push({ type: "image", attrs: { src: n.url, alt: n.alt ?? "" } }); break;
      case "break": out.push({ type: "hardBreak" }); break;
      default: if (n.children) out.push(...inline(n.children, marks)); else if (n.value) out.push(text(n.value, marks));
    }
  }
  return out;
}

/** mdast block nodes -> TipTap block nodes. */
function blocks(nodes: TT[] = []): TT[] {
  const out: TT[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case "heading": out.push({ type: "heading", attrs: { level: Math.min(n.depth, 3) }, content: inline(n.children) }); break;
      case "paragraph": {
        const kids = inline(n.children);
        const imgs = kids.filter((k) => k.type === "image");
        if (imgs.length && imgs.length === kids.length) out.push(...imgs); else out.push(para(kids));
        break;
      }
      case "list": out.push({ type: n.ordered ? "orderedList" : "bulletList", content: (n.children as TT[]).map((li) => ({ type: "listItem", content: blocks(li.children).length ? blocks(li.children) : [para([])] })) }); break;
      case "blockquote": out.push({ type: "blockquote", content: blocks(n.children) }); break;
      case "code": out.push({ type: "codeBlock", ...(n.lang ? { attrs: { language: n.lang } } : {}), content: n.value ? [text(n.value)] : [] }); break;
      case "thematicBreak": out.push({ type: "horizontalRule" }); break;
      case "html": if (n.value?.trim()) out.push(para([text(stripTags(n.value))])); break;
      default: if (n.children) out.push(...blocks(n.children));
    }
  }
  return out;
}

/** TipTap node -> sanitized HTML (used for Notion where we build JSON first). */
export function tiptapToHtml(node: TT): string {
  const kids = (node.content ?? []).map(tiptapToHtml).join("");
  switch (node.type) {
    case "doc": return kids;
    case "paragraph": return `<p>${kids}</p>`;
    case "heading": return `<h${node.attrs?.level ?? 2}>${kids}</h${node.attrs?.level ?? 2}>`;
    case "bulletList": return `<ul>${kids}</ul>`;
    case "orderedList": return `<ol>${kids}</ol>`;
    case "listItem": return `<li>${kids}</li>`;
    case "blockquote": return `<blockquote>${kids}</blockquote>`;
    case "codeBlock": return `<pre><code>${kids}</code></pre>`;
    case "horizontalRule": return "<hr>";
    case "hardBreak": return "<br>";
    case "image": return `<img src="${escHtml(String(node.attrs?.src ?? ""))}" alt="${escHtml(String(node.attrs?.alt ?? ""))}">`;
    case "text": {
      let h = escHtml(node.text ?? "");
      for (const m of node.marks ?? []) {
        if (m.type === "bold") h = `<strong>${h}</strong>`;
        else if (m.type === "italic") h = `<em>${h}</em>`;
        else if (m.type === "strike") h = `<s>${h}</s>`;
        else if (m.type === "code") h = `<code>${h}</code>`;
        else if (m.type === "link" && /^(https?:|mailto:|\/)/i.test(String(m.attrs?.href ?? ""))) h = `<a href="${escHtml(String(m.attrs.href))}" rel="noopener noreferrer">${h}</a>`;
      }
      return h;
    }
    default: return kids;
  }
}

/** Conservative allow-list sanitizer for HTML we store and render. */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|data|vbscript):[^"']*\2/gi, '$1=$2#$2');
}

export const readMinutes = (html: string) => Math.max(1, Math.ceil(stripTags(html).split(/\s+/).filter(Boolean).length / 200));

@Injectable()
export class BlogImportService {
  async run(src: { source: string; content?: string; url?: string; notionApiKey?: string; notionPageId?: string }): Promise<ImportedPost> {
    try {
      if (src.source === "markdown") return await this.markdown(src.content);
      if (src.source === "wordpress") return await this.wordpress(src.url);
      if (src.source === "notion") return await this.notion(src.notionApiKey, src.notionPageId);
    } catch (e) {
      if (e instanceof UnprocessableEntityException) throw e;
      throw new UnprocessableEntityException(`Import failed: ${(e as Error).message}`.slice(0, 300));
    }
    throw new UnprocessableEntityException(`Unsupported import source "${src.source}"`);
  }

  async markdown(md?: string): Promise<ImportedPost> {
    if (!md?.trim()) throw new UnprocessableEntityException("Markdown content is required");
    const [{ unified }, { default: remarkParse }, { default: remarkHtml }] = await Promise.all([esm("unified"), esm("remark-parse"), esm("remark-html")]);
    const tree = unified().use(remarkParse).parse(md) as TT;
    const html = String(await unified().use(remarkParse).use(remarkHtml).process(md));
    let title = "Untitled";
    const children = [...(tree.children as TT[])];
    const h1 = children.findIndex((c) => c.type === "heading" && c.depth === 1);
    if (h1 >= 0) { title = inline(children[h1]!.children).map((t) => t.text ?? "").join("").trim() || title; children.splice(h1, 1); }
    const firstPara = children.find((c) => c.type === "paragraph");
    const excerpt = firstPara ? inline(firstPara.children).map((t) => t.text ?? "").join("").slice(0, 300) : undefined;
    const content = { type: "doc", content: blocks(children) };
    const bodyHtml = h1 >= 0 ? html.replace(/<h1>[\s\S]*?<\/h1>\s*/, "") : html;
    return { title, excerpt, content, contentHtml: sanitizeHtml(bodyHtml), tags: [], source: "markdown" };
  }

  async wordpress(url?: string): Promise<ImportedPost> {
    if (!url) throw new UnprocessableEntityException("A WordPress post URL (or wp-json API URL) is required");
    let api = url.trim();
    if (!/\/wp-json\//.test(api)) {
      let u: URL;
      try { u = new URL(api); } catch { throw new UnprocessableEntityException("Invalid WordPress URL"); }
      const slug = u.pathname.split("/").filter(Boolean).pop();
      if (!slug) throw new UnprocessableEntityException("Could not work out the post from that URL");
      api = /^\d+$/.test(slug) ? `${u.origin}/wp-json/wp/v2/posts/${slug}?_embed=1` : `${u.origin}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&_embed=1`;
    } else if (!api.includes("_embed")) api += (api.includes("?") ? "&" : "?") + "_embed=1";
    const res = await fetch(api, { signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json" } }).catch((e: Error) => { throw new UnprocessableEntityException(`Could not reach WordPress: ${e.message}`); });
    if (!res.ok) throw new UnprocessableEntityException(`WordPress returned HTTP ${res.status}`);
    const raw = (await res.json().catch(() => null)) as TT | TT[] | null;
    const post = Array.isArray(raw) ? raw[0] : raw;
    if (!post?.title) throw new UnprocessableEntityException("No post found at that WordPress URL");
    const html = sanitizeHtml(String(post.content?.rendered ?? ""));
    const media = post._embedded?.["wp:featuredmedia"]?.[0]?.source_url as string | undefined;
    const terms = ((post._embedded?.["wp:term"] ?? []) as TT[][]).flat().filter((t) => t.taxonomy === "post_tag").map((t) => String(t.name));
    const paras = html.split(/<\/p>/i).map(stripTags).filter(Boolean);
    return {
      title: stripTags(String(post.title.rendered ?? post.title)), excerpt: stripTags(String(post.excerpt?.rendered ?? "")).slice(0, 300) || undefined,
      content: { type: "doc", content: paras.length ? paras.map((p) => para([text(p)])) : [para([])] }, contentHtml: html, coverImage: media,
      tags: terms.slice(0, 20), publishedAt: post.date ? new Date(post.date) : undefined, slug: post.slug, source: "wordpress", sourceUrl: url,
    };
  }

  private async notionGet(path: string, key: string): Promise<TT> {
    const res = await fetch(`https://api.notion.com/v1/${path}`, { signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${key}`, "Notion-Version": "2022-06-28" } })
      .catch((e: Error) => { throw new UnprocessableEntityException(`Could not reach Notion: ${e.message}`); });
    if (res.status === 401) throw new UnprocessableEntityException("Notion rejected the API key");
    if (res.status === 404) throw new UnprocessableEntityException("Notion page not found — share the page with your integration");
    if (!res.ok) throw new UnprocessableEntityException(`Notion returned HTTP ${res.status}`);
    return (await res.json()) as TT;
  }

  private rich(rt: TT[] = []): TT[] {
    return rt.filter((r) => r.plain_text).map((r) => {
      const a = r.annotations ?? {};
      const marks: TT[] = [];
      if (a.bold) marks.push({ type: "bold" });
      if (a.italic) marks.push({ type: "italic" });
      if (a.strikethrough) marks.push({ type: "strike" });
      if (a.code) marks.push({ type: "code" });
      if (r.href) marks.push({ type: "link", attrs: { href: r.href } });
      return text(r.plain_text, marks);
    });
  }

  /** Public so the preview and import share one mapping. */
  async notion(key?: string, pageId?: string): Promise<ImportedPost & { blocks?: number }> {
    if (!key || !pageId) throw new UnprocessableEntityException("notionApiKey and notionPageId are required");
    const id = pageId.trim().replace(/^.*-/, "").replace(/[^0-9a-f]/gi, "") || pageId.trim();
    const page = await this.notionGet(`pages/${id}`, key);
    const titleProp = Object.values((page.properties ?? {}) as Record<string, TT>).find((p) => p.type === "title");
    const title = (titleProp?.title as TT[] | undefined)?.map((t) => t.plain_text).join("") || "Untitled";
    const cover = page.cover?.external?.url ?? page.cover?.file?.url;
    const kids: TT[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const r = await this.notionGet(`blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`, key);
      kids.push(...((r.results ?? []) as TT[]));
      if (!r.has_more) break;
      cursor = r.next_cursor;
    }
    const out: TT[] = [];
    let list: TT | null = null;
    for (const b of kids) {
      const t = b.type as string, d = (b[t] ?? {}) as TT;
      if (t === "bulleted_list_item" || t === "numbered_list_item") {
        const want = t === "bulleted_list_item" ? "bulletList" : "orderedList";
        if (!list || list.type !== want) { list = { type: want, content: [] }; out.push(list); }
        list.content!.push({ type: "listItem", content: [para(this.rich(d.rich_text))] });
        continue;
      }
      list = null;
      if (t === "paragraph") out.push(para(this.rich(d.rich_text)));
      else if (t === "heading_1" || t === "heading_2" || t === "heading_3") out.push({ type: "heading", attrs: { level: Number(t.slice(-1)) }, content: this.rich(d.rich_text) });
      else if (t === "image") { const src = d.external?.url ?? d.file?.url; if (src) out.push({ type: "image", attrs: { src, alt: this.rich(d.caption).map((x) => x.text).join("") } }); }
      else if (t === "code") out.push({ type: "codeBlock", attrs: { language: d.language ?? null }, content: this.rich(d.rich_text).map((x) => ({ type: "text", text: x.text })) });
      else if (t === "quote") out.push({ type: "blockquote", content: [para(this.rich(d.rich_text))] });
      else if (t === "divider") out.push({ type: "horizontalRule" });
    }
    const doc = { type: "doc", content: out.length ? out : [para([])] };
    const html = sanitizeHtml(tiptapToHtml(doc));
    const first = stripTags(html).slice(0, 300);
    return { title, excerpt: first || undefined, content: doc, contentHtml: html, coverImage: cover, tags: [], source: "notion", sourceUrl: String(page.url ?? ""), blocks: kids.length };
  }
}
