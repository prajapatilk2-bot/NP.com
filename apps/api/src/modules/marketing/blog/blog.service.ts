import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { BlogPostStatus, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { toJson } from "../../../common/utils/json.util";
import type { AdminBlogQueryDto, BlogListQueryDto, CreateBlogDto, UpdateBlogDto } from "../dto/blog.dto";
import { BlogImportService, type ImportedPost, readMinutes, sanitizeHtml, tiptapToHtml } from "./blog-import.service";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 90).replace(/^-|-$/g, "") || "post";
const LIST_SELECT = { id: true, title: true, slug: true, excerpt: true, coverImage: true, publishedAt: true, authorName: true, authorAvatarUrl: true, tags: true, readTimeMinutes: true, viewCount: true } satisfies Prisma.BlogPostSelect;

@Injectable()
export class BlogService {
  private readonly logger = new Logger(BlogService.name);
  constructor(private readonly prisma: PrismaClient, private readonly importer: BlogImportService) {}

  private async uniqueSlug(base: string, ignoreId?: string): Promise<string> {
    let slug = slugify(base), n = 1;
    for (;;) {
      const hit = await this.prisma.blogPost.findUnique({ where: { slug }, select: { id: true } });
      if (!hit || hit.id === ignoreId) return slug;
      slug = `${slugify(base)}-${++n}`;
    }
  }

  async publicList(q: BlogListQueryDto) {
    const where: Prisma.BlogPostWhereInput = {
      status: BlogPostStatus.PUBLISHED,
      ...(q.tag ? { tags: { has: q.tag } } : {}),
      ...(q.search ? { OR: [{ title: { contains: q.search, mode: "insensitive" } }, { excerpt: { contains: q.search, mode: "insensitive" } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({ where, select: LIST_SELECT, orderBy: { publishedAt: "desc" }, ...skipTake(q) }),
      this.prisma.blogPost.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async publicGet(slug: string) {
    const post = await this.prisma.blogPost.findFirst({ where: { slug, status: BlogPostStatus.PUBLISHED } });
    if (!post) throw new NotFoundException("Post not found");
    // non-blocking view counter
    void this.prisma.blogPost.update({ where: { id: post.id }, data: { viewCount: { increment: 1 } } }).catch((e: Error) => this.logger.warn(`viewCount: ${e.message}`));
    return post;
  }

  async adminList(q: AdminBlogQueryDto) {
    const where: Prisma.BlogPostWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.tag ? { tags: { has: q.tag } } : {}),
      ...(q.search ? { title: { contains: q.search, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({ where, select: { ...LIST_SELECT, status: true, source: true, updatedAt: true, createdAt: true }, orderBy: { updatedAt: "desc" }, ...skipTake(q) }),
      this.prisma.blogPost.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async adminGet(id: string) {
    const p = await this.prisma.blogPost.findUnique({ where: { id } });
    if (!p) throw new NotFoundException("Post not found");
    return p;
  }

  private body(dto: CreateBlogDto | UpdateBlogDto) {
    const html = dto.contentHtml !== undefined ? sanitizeHtml(dto.contentHtml) : dto.content ? sanitizeHtml(tiptapToHtml(dto.content)) : undefined;
    return html;
  }

  async create(dto: CreateBlogDto) {
    const html = this.body(dto);
    const status = dto.status ?? BlogPostStatus.DRAFT;
    return this.prisma.blogPost.create({
      data: {
        title: dto.title.trim(), slug: await this.uniqueSlug(dto.slug?.trim() || dto.title), excerpt: dto.excerpt ?? null,
        content: toJson(dto.content ?? { type: "doc", content: [{ type: "paragraph" }] }), contentHtml: html ?? null, coverImage: dto.coverImage ?? null, status,
        publishedAt: status === BlogPostStatus.PUBLISHED ? dto.publishedAt ?? new Date() : dto.publishedAt ?? null,
        authorName: dto.authorName ?? null, authorAvatarUrl: dto.authorAvatarUrl ?? null, metaTitle: dto.metaTitle ?? null, metaDescription: dto.metaDescription ?? null,
        faqItems: dto.faqItems?.length ? toJson(dto.faqItems) : Prisma.DbNull, tags: dto.tags ?? [], readTimeMinutes: html ? readMinutes(html) : null,
        source: dto.source ?? "manual", sourceUrl: dto.sourceUrl ?? null,
      },
    });
  }

  async update(id: string, dto: UpdateBlogDto) {
    const cur = await this.adminGet(id);
    const html = this.body(dto);
    const data: Prisma.BlogPostUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.slug !== undefined && dto.slug.trim() && dto.slug !== cur.slug) {
      const s = await this.uniqueSlug(dto.slug, id);
      if (s !== slugify(dto.slug)) throw new ConflictException("Slug already in use");
      data.slug = s;
    }
    for (const k of ["excerpt", "coverImage", "authorName", "authorAvatarUrl", "metaTitle", "metaDescription", "sourceUrl"] as const) if (dto[k] !== undefined) data[k] = dto[k] || null;
    if (dto.content !== undefined) data.content = toJson(dto.content);
    if (html !== undefined) { data.contentHtml = html; data.readTimeMinutes = readMinutes(html); }
    if (dto.tags !== undefined) data.tags = dto.tags;
    if (dto.faqItems !== undefined) data.faqItems = dto.faqItems.length ? toJson(dto.faqItems) : Prisma.DbNull;
    if (dto.status !== undefined) {
      data.status = dto.status;
      if (dto.status === BlogPostStatus.PUBLISHED && !cur.publishedAt && dto.publishedAt === undefined) data.publishedAt = new Date();
    }
    if (dto.publishedAt !== undefined) data.publishedAt = dto.publishedAt;
    return this.prisma.blogPost.update({ where: { id }, data });
  }

  async archive(id: string) {
    await this.adminGet(id);
    return this.prisma.blogPost.update({ where: { id }, data: { status: BlogPostStatus.ARCHIVED } });
  }

  /** Imports always create a DRAFT. Nothing is auto-published. */
  async import(src: Parameters<BlogImportService["run"]>[0]) {
    const p: ImportedPost = await this.importer.run(src);
    return this.prisma.blogPost.create({
      data: {
        title: p.title.slice(0, 200), slug: await this.uniqueSlug(p.slug || p.title), excerpt: p.excerpt?.slice(0, 300) ?? null, content: toJson(p.content), contentHtml: p.contentHtml,
        coverImage: p.coverImage ?? null, status: BlogPostStatus.DRAFT, publishedAt: null, tags: p.tags, readTimeMinutes: readMinutes(p.contentHtml), source: p.source, sourceUrl: p.sourceUrl ?? null,
      },
    });
  }

  async preview(key: string, pageId: string) {
    const p = await this.importer.run({ source: "notion", notionApiKey: key, notionPageId: pageId });
    return { title: p.title, excerpt: p.excerpt ?? "", coverImage: p.coverImage ?? null };
  }
}
