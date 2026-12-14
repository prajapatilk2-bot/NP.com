import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, PaginationDto, skipTake } from "../../common/dto/pagination.dto";
import type { ReorderItemDto } from "../../common/dto/reorder.dto";
import { slugify } from "../../common/utils/slug.util";
import type { CreateCategoryDto, UpdateCategoryDto } from "./dto/category.dto";

type Flat = Prisma.ProductCategoryGetPayload<{ include: { _count: { select: { productMaps: true } }; imageMedia: true } }>;
export type CategoryNode = Flat & { children: CategoryNode[] };

function buildTree(rows: Flat[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots: CategoryNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    // A node whose parent is missing (e.g. inactive parent) is treated as a root.
    (parent ? parent.children : roots).push(n);
  }
  const sort = (list: CategoryNode[]) => { list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)); list.forEach((c) => sort(c.children)); };
  sort(roots);
  return roots;
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaClient) {}

  async tree(opts: { includeInactive?: boolean } = {}) {
    const rows = await this.prisma.productCategory.findMany({
      where: opts.includeInactive ? {} : { isActive: true },
      include: { _count: { select: { productMaps: true } }, imageMedia: true },
    });
    return buildTree(rows);
  }

  /** Category + breadcrumbs + paginated active products. */
  async findBySlug(slug: string, page: PaginationDto) {
    const category = await this.prisma.productCategory.findFirst({
      where: { slug, isActive: true },
      include: { children: { where: { isActive: true }, orderBy: { sortOrder: "asc" }, include: { imageMedia: true } }, imageMedia: true },
    });
    if (!category) throw new NotFoundException("Category not found");

    // Include products of direct sub-categories so parent pages aren't empty.
    const categoryIds = [category.id, ...category.children.map((c) => c.id)];
    const where: Prisma.ProductWhereInput = { isActive: true, categoryMaps: { some: { categoryId: { in: categoryIds } } } };
    const [products, total, breadcrumbs] = await Promise.all([
      this.prisma.product.findMany({
        where, ...skipTake(page), orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
        include: { images: { orderBy: { sortOrder: "asc" }, take: 2 }, variants: { where: { isActive: true }, orderBy: { price: "asc" }, select: { id: true, name: true, price: true, comparePrice: true } } },
      }),
      this.prisma.product.count({ where }),
      this.breadcrumbs(category.id),
    ]);
    return { category, breadcrumbs, products: paginated(products, total, page) };
  }

  async breadcrumbs(categoryId: string) {
    const trail: { id: string; slug: string; name: string }[] = [];
    let currentId: string | null = categoryId;
    for (let depth = 0; currentId && depth < 10; depth++) {
      const row: { id: string; slug: string; name: string; parentId: string | null } | null = await this.prisma.productCategory.findUnique({ where: { id: currentId }, select: { id: true, slug: true, name: true, parentId: true } });
      if (!row) break;
      trail.unshift({ id: row.id, slug: row.slug, name: row.name });
      currentId = row.parentId;
    }
    return trail;
  }

  async create(dto: CreateCategoryDto) {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) throw new BadRequestException("Could not derive a slug from the name; provide one");
    if (dto.parentId) await this.assertExists(dto.parentId, "Parent category not found");
    return this.prisma.productCategory.create({ data: { ...dto, slug } });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    if (dto.parentId) {
      await this.assertExists(dto.parentId, "Parent category not found");
      await this.assertNoCycle(id, dto.parentId);
    }
    return this.prisma.productCategory.update({ where: { id }, data: dto });
  }

  async remove(id: string) {
    const category = await this.prisma.productCategory.findUnique({ where: { id }, include: { _count: { select: { productMaps: true, children: true } } } });
    if (!category) throw new NotFoundException("Category not found");
    if (category._count.productMaps > 0) throw new ConflictException("Category still has products assigned");
    if (category._count.children > 0) throw new ConflictException("Category still has sub-categories");
    await this.prisma.productCategory.delete({ where: { id } });
    return { id, deleted: true };
  }

  async reorder(items: ReorderItemDto[]) {
    const ids = items.map((i) => i.id);
    if ((await this.prisma.productCategory.count({ where: { id: { in: ids } } })) !== new Set(ids).size) throw new BadRequestException("Unknown category id in reorder list");
    await this.prisma.$transaction(items.map((i) => this.prisma.productCategory.update({ where: { id: i.id }, data: { sortOrder: i.sortOrder } })));
    return this.tree({ includeInactive: true });
  }

  private async assertExists(id: string, message: string) {
    if (!(await this.prisma.productCategory.findUnique({ where: { id }, select: { id: true } }))) throw new BadRequestException(message);
  }

  /** Prevent making a category its own ancestor. */
  private async assertNoCycle(id: string, newParentId: string) {
    let cursor: string | null = newParentId;
    for (let depth = 0; cursor && depth < 20; depth++) {
      if (cursor === id) throw new BadRequestException("A category cannot be moved under itself or its descendants");
      const row: { parentId: string | null } | null = await this.prisma.productCategory.findUnique({ where: { id: cursor }, select: { parentId: true } });
      cursor = row?.parentId ?? null;
    }
  }
}
