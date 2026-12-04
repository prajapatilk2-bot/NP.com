import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { CmsService } from "./cms.service";
import { CmsListQueryDto, CreateBannerDto, CreatePageDto, MenuLocationParamDto, SlugParamCmsDto, UpdateBannerDto, UpdateMenuDto, UpdatePageDto } from "./dto/cms.dto";

@ApiTags("CMS")
@Public()
@Controller("cms")
export class CmsController {
  constructor(private readonly cms: CmsService) {}

  // "homepage" is its own route, declared before pages/:slug is irrelevant (different prefix) — kept explicit for clarity.
  @Get("homepage")
  @ApiDoc("Homepage composite: active banners + featured products + homepage sections")
  homepage(@OptionalCustomer() user?: AuthUser) {
    return this.cms.homepage(user?.id);
  }

  @Get("pages/:slug")
  @ApiDoc("A published page (sections JSON)", { errors: [400, 404] })
  page(@Param() { slug }: SlugParamCmsDto) {
    return this.cms.publicPage(slug);
  }

  @Get("banners")
  @ApiDoc("Active banners (scheduled-window filtered). Signed-in customers also get banners targeted at their segments, first")
  banners(@OptionalCustomer() user?: AuthUser) {
    return this.cms.publicBanners(user?.id);
  }

  @Get("menus/:location")
  @ApiDoc("Navigation menu items for header | footer | mobile", { errors: [400, 404] })
  menu(@Param() { location }: MenuLocationParamDto) {
    return this.cms.publicMenu(location);
  }
}

@ApiTags("Admin / CMS")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/cms")
export class AdminCmsController {
  constructor(private readonly cms: CmsService) {}

  @Get("pages")
  @ApiDoc("List pages", { errors: [401, 403] })
  pages(@Query() q: CmsListQueryDto) {
    return this.cms.listPages(q);
  }

  @Roles(...ADMIN_WRITE) @Post("pages")
  @ApiDoc("Create a page", { status: 201, errors: [400, 401, 403, 409] })
  createPage(@Body() dto: CreatePageDto) {
    return this.cms.createPage(dto);
  }

  @Roles(...ADMIN_WRITE) @Patch("pages/:id")
  @ApiDoc("Update a page", { errors: [400, 401, 403, 404, 409] })
  updatePage(@Param() { id }: IdParamDto, @Body() dto: UpdatePageDto) {
    return this.cms.updatePage(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete("pages/:id")
  @ApiDoc("Delete a page", { errors: [401, 403, 404] })
  deletePage(@Param() { id }: IdParamDto) {
    return this.cms.deletePage(id);
  }

  @Get("banners")
  @ApiDoc("List banners (including inactive / scheduled)", { errors: [401, 403] })
  banners(@Query() q: CmsListQueryDto) {
    return this.cms.listBanners(q);
  }

  @Roles(...ADMIN_WRITE) @Post("banners")
  @ApiDoc("Create a banner", { status: 201, errors: [400, 401, 403] })
  createBanner(@Body() dto: CreateBannerDto) {
    return this.cms.createBanner(dto);
  }

  @Roles(...ADMIN_WRITE) @Patch("banners/:id")
  @ApiDoc("Update a banner", { errors: [400, 401, 403, 404] })
  updateBanner(@Param() { id }: IdParamDto, @Body() dto: UpdateBannerDto) {
    return this.cms.updateBanner(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete("banners/:id")
  @ApiDoc("Delete a banner", { errors: [401, 403, 404] })
  deleteBanner(@Param() { id }: IdParamDto) {
    return this.cms.deleteBanner(id);
  }

  @Get("menus")
  @ApiDoc("List navigation menus", { errors: [401, 403] })
  menus() {
    return this.cms.listMenus();
  }

  @Roles(...ADMIN_WRITE) @Patch("menus/:location")
  @ApiDoc("Replace a menu's items JSON (creates the menu if missing)", { errors: [400, 401, 403] })
  updateMenu(@Param() { location }: MenuLocationParamDto, @Body() dto: UpdateMenuDto) {
    return this.cms.updateMenu(location, dto);
  }
}
