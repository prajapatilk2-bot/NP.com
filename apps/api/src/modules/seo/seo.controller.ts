import { Body, Controller, Get, Param, Patch, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { CategorySeoDto, ProductSeoDto } from "./dto/seo.dto";
import { SeoService } from "./seo.service";

@ApiTags("SEO")
@Public()
@Controller("seo")
export class SeoController {
  constructor(private readonly seo: SeoService) {}

  @Get("sitemap-data")
  @ApiDoc("Active products and categories (slug, updatedAt, priority) plus static pages, for sitemap.xml")
  sitemapData() { return this.seo.sitemapData(); }

  @Get("settings")
  @ApiDoc("Public SEO / company settings used by the storefront for metadata and structured data (no secrets)")
  settings() { return this.seo.getSettings(); }
}

@ApiTags("Admin / SEO")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin")
export class AdminSeoController {
  constructor(private readonly seo: SeoService) {}

  @Get("seo/settings")
  @ApiDoc("All seo.* and general.* settings", { errors: [401, 403] })
  get() { return this.seo.getSettings(); }

  @Roles(...ADMIN_WRITE) @Patch("seo/settings")
  @ApiDoc("Update any seo.* / general.* setting; general.storefront_url must be a valid URL", { errors: [400, 401, 403] })
  update(@Body() body: Record<string, unknown>, @CurrentUser() admin: AuthUser, @Req() req: Request) {
    return this.seo.updateSettings(body ?? {}, admin.id, req.ip);
  }

  @Roles(...ADMIN_WRITE) @Patch("products/:id/seo")
  @ApiDoc("Update a product's SEO fields (meta, OG image, canonical URL, FAQ items)", { errors: [400, 401, 403, 404] })
  product(@Param() { id }: IdParamDto, @Body() dto: ProductSeoDto) { return this.seo.updateProductSeo(id, dto); }

  @Roles(...ADMIN_WRITE) @Patch("categories/:id/seo")
  @ApiDoc("Update a category's SEO fields (meta, OG image, FAQ items)", { errors: [400, 401, 403, 404] })
  category(@Param() { id }: IdParamDto, @Body() dto: CategorySeoDto) { return this.seo.updateCategorySeo(id, dto); }
}
