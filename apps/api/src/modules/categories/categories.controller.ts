import { Body, Controller, Delete, Get, Param, ParseArrayPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { PaginationDto } from "../../common/dto/pagination.dto";
import { ReorderItemDto } from "../../common/dto/reorder.dto";
import { SlugParamDto } from "../products/dto/product.dto";
import { CategoriesService } from "./categories.service";
import { CreateCategoryDto, UpdateCategoryDto } from "./dto/category.dto";

@ApiTags("Categories")
@Public()
@Controller("categories")
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiDoc("Full active category tree")
  tree() {
    return this.categories.tree();
  }

  @Get(":slug")
  @ApiDoc("Category with breadcrumbs and paginated products", { errors: [400, 404] })
  bySlug(@Param() { slug }: SlugParamDto, @Query() page: PaginationDto) {
    return this.categories.findBySlug(slug, page);
  }
}

@ApiTags("Admin / Categories")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/categories")
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiDoc("Full category tree including inactive (admin)", { errors: [401, 403] })
  tree() {
    return this.categories.tree({ includeInactive: true });
  }

  @Roles(...ADMIN_WRITE) @Post()
  @ApiDoc("Create a category", { status: 201, errors: [400, 401, 403, 409] })
  create(@Body() dto: CreateCategoryDto) {
    return this.categories.create(dto);
  }

  // Declared before :id so "reorder" is not parsed as an id.
  @Roles(...ADMIN_WRITE) @Patch("reorder")
  @ApiBody({ type: [ReorderItemDto] })
  @ApiDoc("Reorder categories: body is an array of { id, sortOrder }", { errors: [400, 401, 403] })
  reorder(@Body(new ParseArrayPipe({ items: ReorderItemDto, whitelist: true, forbidNonWhitelisted: true })) items: ReorderItemDto[]) {
    return this.categories.reorder(items);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id")
  @ApiDoc("Update a category", { errors: [400, 401, 403, 404, 409] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateCategoryDto) {
    return this.categories.update(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id")
  @ApiDoc("Delete a category (only when it has no products or children)", { errors: [401, 403, 404, 409] })
  remove(@Param() { id }: IdParamDto) {
    return this.categories.remove(id);
  }
}
