import { Body, Controller, Delete, Get, Param, ParseArrayPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { ReorderItemDto } from "../../common/dto/reorder.dto";
import { AddImageDto, ByIdsQueryDto, CreateProductDto, CreateVariantDto, ProductImageParamDto, ProductQueryDto, ProductVariantParamDto, SearchQueryDto, SlugParamDto, UpdateDimensionsDto, UpdateProductDto, UpdateVariantDto } from "./dto/product.dto";
import { ProductsService } from "./products.service";

@ApiTags("Products")
@Public()
@Controller("products")
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiDoc("Paginated product list (filters: categoryId, minPrice, maxPrice, isFeatured, search, sort)", { description: "{ data, total, page, limit, totalPages }", errors: [400] })
  list(@Query() q: ProductQueryDto) {
    return this.products.list(q);
  }

  // Declared before :slug so "search" is not captured as a slug.
  @Get("search")
  @ApiDoc("Search products by name, description, tags and SKU", { errors: [400] })
  search(@Query() q: SearchQueryDto) {
    return this.products.search(q);
  }

  @Get("by-ids")
  @ApiDoc("Active products by id (max 20), in the order requested; used by the product carousel block", { errors: [400] })
  byIds(@Query() q: ByIdsQueryDto) {
    return this.products.byIds(q.ids.split(","));
  }

  @Get(":slug")
  @ApiDoc("Product detail with variants, images and categories", { errors: [404] })
  detail(@Param() { slug }: SlugParamDto) {
    return this.products.findBySlug(slug);
  }

  @Get(":slug/related")
  @ApiDoc("Up to 6 related products from the same categories", { errors: [404] })
  related(@Param() { slug }: SlugParamDto) {
    return this.products.related(slug);
  }
}

@ApiTags("Admin / Products")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/products")
export class AdminProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiDoc("List all products including inactive (admin)", { errors: [401, 403] })
  list(@Query() q: ProductQueryDto) {
    return this.products.list(q, { admin: true });
  }

  @Get(":id")
  @ApiDoc("Product by id including inactive variants and cost price (admin)", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) {
    return this.products.adminFindById(id);
  }

  @Roles(...ADMIN_WRITE) @Post()
  @ApiDoc("Create a product (optionally with variants and categories)", { status: 201, errors: [400, 401, 403, 409] })
  create(@Body() dto: CreateProductDto) {
    return this.products.create(dto);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id")
  @ApiDoc("Update a product", { errors: [400, 401, 403, 404, 409] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateProductDto) {
    return this.products.update(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id/dimensions")
  @ApiDoc("Set shipping dimensions (cm) and unit weight (g) — used by packaging bin-packing", { errors: [400, 401, 403, 404] })
  dimensions(@Param() { id }: IdParamDto, @Body() dto: UpdateDimensionsDto) {
    return this.products.updateDimensions(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id")
  @ApiDoc("Soft delete (sets isActive=false)", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto) {
    return this.products.softDelete(id);
  }

  @Roles(...ADMIN_WRITE) @Post(":id/images")
  @ApiDoc("Add an image", { status: 201, errors: [400, 401, 403, 404] })
  addImage(@Param() { id }: IdParamDto, @Body() dto: AddImageDto) {
    return this.products.addImage(id, dto);
  }

  // Declared before :imageId routes.
  @Roles(...ADMIN_WRITE) @Patch(":id/images/reorder")
  @ApiBody({ type: [ReorderItemDto] })
  @ApiDoc("Reorder images: body is an array of { id, sortOrder }", { errors: [400, 401, 403] })
  reorder(@Param() { id }: IdParamDto, @Body(new ParseArrayPipe({ items: ReorderItemDto, whitelist: true, forbidNonWhitelisted: true })) items: ReorderItemDto[]) {
    return this.products.reorderImages(id, items);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id/images/:imageId")
  @ApiDoc("Delete an image", { errors: [401, 403, 404] })
  removeImage(@Param() { id, imageId }: ProductImageParamDto) {
    return this.products.removeImage(id, imageId);
  }

  @Roles(...ADMIN_WRITE) @Post(":id/variants")
  @ApiDoc("Create a variant", { status: 201, errors: [400, 401, 403, 404, 409] })
  createVariant(@Param() { id }: IdParamDto, @Body() dto: CreateVariantDto) {
    return this.products.createVariant(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id/variants/:vid")
  @ApiDoc("Update a variant", { errors: [400, 401, 403, 404, 409] })
  updateVariant(@Param() { id, vid }: ProductVariantParamDto, @Body() dto: UpdateVariantDto) {
    return this.products.updateVariant(id, vid, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id/variants/:vid")
  @ApiDoc("Soft delete a variant", { errors: [401, 403, 404] })
  removeVariant(@Param() { id, vid }: ProductVariantParamDto) {
    return this.products.softDeleteVariant(id, vid);
  }
}
