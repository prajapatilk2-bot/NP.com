import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import type { Request } from "express";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { CmsService } from "./cms.service";
import {
  CmsListQueryDto,
  ContactMessageDto,
  ContactMessageListQueryDto,
  ContactMessageResponseDto,
  CreateBannerDto,
  CreatePageDto,
  CreatePageTemplateDto,
  MenuLocationParamDto,
  SlugParamCmsDto,
  UpdateBannerDto,
  UpdateMenuDto,
  UpdatePageDto,
  UpdatePageTemplateDto,
} from "./dto/cms.dto";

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

// Public page route used by the storefront /p/<slug> renderer.
// Returns only published pages whose publishAt has passed; 404 otherwise.
@ApiTags("CMS")
@Public()
@Controller("public")
export class PublicPagesController {
  constructor(private readonly cms: CmsService) {}

  @Get("pages/:slug")
  @ApiDoc("A published page (blocks + media) for the storefront", { errors: [400, 404] })
  page(@Param() { slug }: SlugParamCmsDto) {
    return this.cms.publicPageBySlug(slug);
  }

  @Get("pages/preview/:token")
  @ApiDoc("Validate a page draft preview token and return the page", { errors: [401, 404] })
  preview(@Param("token") token: string) {
    return this.cms.findPageByPreviewToken(token);
  }

  @Post("contact")
  @ApiDoc("Contact form submission (rate-limited)", { status: 201, errors: [400, 429] })
  contact(@Body() dto: ContactMessageDto, @Req() req: Request, @Headers("x-visitor-ip") visitorIp?: string) {
    // The storefront proxy sets X-Visitor-IP to the real client IP; fall back to req.ip for direct calls.
    return this.cms.createContactMessage(dto, visitorIp ?? req.ip ?? "unknown");
  }
}

@ApiTags("Admin / CMS")
@ApiBearerAuth()
@Controller("admin/cms")
export class AdminCmsController {
  constructor(private readonly cms: CmsService) {}

  @Get("pages")
  @Roles(...ADMIN_READ)
  @ApiDoc("List pages", { errors: [401, 403] })
  pages(@Query() q: CmsListQueryDto) {
    return this.cms.listPages(q);
  }

  @Get("pages/:id")
  @Roles(...ADMIN_READ)
  @ApiDoc("Get a single page by id", { errors: [401, 403, 404] })
  getPage(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.cms.getPage(id);
  }

  @Roles(...ADMIN_WRITE)
  @Post("pages")
  @ApiDoc("Create a page", { status: 201, errors: [400, 401, 403, 409] })
  createPage(@Body() dto: CreatePageDto, @CurrentUser() actor: AuthUser) {
    return this.cms.createPage(dto, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Patch("pages/:id")
  @ApiDoc("Update a page", { errors: [400, 401, 403, 404, 409] })
  updatePage(@Param() { id }: IdParamDto, @Body() dto: UpdatePageDto, @CurrentUser() actor: AuthUser) {
    return this.cms.updatePage(id, dto, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Post("pages/:id/publish")
  @ApiDoc("Publish a draft/scheduled page", { errors: [401, 403, 404] })
  publishPage(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.cms.publishPage(id, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Post("pages/:id/unpublish")
  @ApiDoc("Unpublish a page (back to draft)", { errors: [401, 403, 404] })
  unpublishPage(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.cms.unpublishPage(id, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Post("pages/:id/duplicate")
  @ApiDoc("Duplicate a page (draft copy, new slug)", { status: 201, errors: [401, 403, 404] })
  duplicatePage(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.cms.duplicatePage(id, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Patch("pages/:id/homepage")
  @ApiDoc("Set a page as the homepage (only one homepage at a time)", { errors: [401, 403, 404] })
  setHomepage(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.cms.setHomepage(id, actor.id);
  }

  @Roles(...ADMIN_WRITE)
  @Delete("pages/:id")
  @ApiDoc("Delete a page (blocked when linked by menus/banners/blocks)", { errors: [401, 403, 404, 409] })
  deletePage(@Param() { id }: IdParamDto) {
    return this.cms.deletePage(id);
  }

  @Roles(...ADMIN_READ)
  @Get("pages/:id/where-used")
  @ApiDoc("Where-used: all places that link to a page", { errors: [401, 403, 404] })
  whereUsedPage(@Param() { id }: IdParamDto) {
    return this.cms.whereUsed("page", id);
  }

  @Roles(...ADMIN_READ)
  @Get("where-used/:targetType/:targetId")
  @ApiDoc("Where-used: all places that link to any target (page, product, category, collection, faq)", { errors: [401, 403, 404] })
  whereUsed(@Param() params: { targetType: string; targetId: string }) {
    return this.cms.whereUsed(params.targetType, params.targetId);
  }

  @Roles(...ADMIN_READ)
  @Get("pages/:id/revisions")
  @ApiDoc("List revisions for a page (last 30)", { errors: [401, 403, 404] })
  listRevisions(@Param() { id }: IdParamDto) {
    return this.cms.listRevisions(id);
  }

  @Roles(...ADMIN_READ)
  @Get("contact-messages")
  @ApiDoc("List contact form submissions", { errors: [401, 403] })
  listContactMessages(@Query() q: ContactMessageListQueryDto) {
    return this.cms.listContactMessages(q);
  }

  @Roles(...ADMIN_WRITE)
  @Post("pages/:id/revisions/:revisionId/restore")
  @ApiDoc("Restore a page to an earlier revision", { errors: [401, 403, 404] })
  restoreRevision(@Param() { id, revisionId }: { id: string; revisionId: string }, @CurrentUser() actor: AuthUser) {
    return this.cms.restoreRevision(id, revisionId, actor.id);
  }

  @Roles(...ADMIN_READ)
  @Post("pages/:id/preview-token")
  @ApiDoc("Generate a short-lived signed token for previewing a page draft in the storefront", { errors: [401, 403, 404] })
  previewToken(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return { token: this.cms.generatePagePreviewToken(id), ttlSeconds: 600 };
  }

  @Get("banners")
  @Roles(...ADMIN_READ)
  @ApiDoc("List banners (including inactive / scheduled)", { errors: [401, 403] })
  banners(@Query() q: CmsListQueryDto) {
    return this.cms.listBanners(q);
  }

  @Roles(...ADMIN_WRITE)
  @Post("banners")
  @ApiDoc("Create a banner", { status: 201, errors: [400, 401, 403] })
  createBanner(@Body() dto: CreateBannerDto) {
    return this.cms.createBanner(dto);
  }

  @Roles(...ADMIN_WRITE)
  @Patch("banners/:id")
  @ApiDoc("Update a banner", { errors: [400, 401, 403, 404] })
  updateBanner(@Param() { id }: IdParamDto, @Body() dto: UpdateBannerDto) {
    return this.cms.updateBanner(id, dto);
  }

  @Roles(...ADMIN_WRITE)
  @Delete("banners/:id")
  @ApiDoc("Delete a banner", { errors: [401, 403, 404] })
  deleteBanner(@Param() { id }: IdParamDto) {
    return this.cms.deleteBanner(id);
  }

  @Get("menus")
  @Roles(...ADMIN_READ)
  @ApiDoc("List navigation menus", { errors: [401, 403] })
  menus() {
    return this.cms.listMenus();
  }

  @Roles(...ADMIN_WRITE)
  @Patch("menus/:location")
  @ApiDoc("Replace a menu's items JSON (creates the menu if missing)", { errors: [400, 401, 403] })
  updateMenu(@Param() { location }: MenuLocationParamDto, @Body() dto: UpdateMenuDto) {
    return this.cms.updateMenu(location, dto);
  }
}

// Page templates (save as template / new from template).
@ApiTags("Admin / CMS Templates")
@ApiBearerAuth()
@Controller("admin/cms/templates")
export class AdminCmsTemplatesController {
  constructor(private readonly cms: CmsService) {}

  @Get()
  @Roles(...ADMIN_READ)
  @ApiDoc("List page templates", { errors: [401, 403] })
  list() {
    return this.cms.listTemplates();
  }

  @Get(":id")
  @Roles(...ADMIN_READ)
  @ApiDoc("Get a template by id", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) {
    return this.cms.getTemplate(id);
  }

  @Roles(...ADMIN_WRITE)
  @Post()
  @ApiDoc("Create a page template", { status: 201, errors: [400, 401, 403] })
  create(@Body() dto: CreatePageTemplateDto) {
    return this.cms.createTemplate(dto);
  }

  @Roles(...ADMIN_WRITE)
  @Patch(":id")
  @ApiDoc("Update a template", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdatePageTemplateDto) {
    return this.cms.updateTemplate(id, dto);
  }

  @Roles(...ADMIN_WRITE)
  @Delete(":id")
  @ApiDoc("Delete a template", { errors: [401, 403, 404] })
  delete(@Param() { id }: IdParamDto) {
    return this.cms.deleteTemplate(id);
  }
}
