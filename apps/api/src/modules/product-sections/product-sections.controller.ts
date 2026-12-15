import { Body, Controller, Delete, Get, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { CopySectionsDto, CreateTemplateDto, ReorderSectionsDto, UpsertSectionDto } from "./dto/product-section.dto";
import { ProductSectionsService } from "./product-sections.service";

class ProductSectionParamDto extends IdParamDto {
  sectionId!: string;
}

// ─── Public ──────────────────────────────────────────────────────────────────

@ApiTags("Products")
@Public()
@Controller("products/:id/sections")
export class ProductSectionsPublicController {
  constructor(private readonly svc: ProductSectionsService) {}

  @Get()
  @ApiDoc("Published sections for a product (visible + scheduled only)", { errors: [404] })
  list(@Param() { id }: IdParamDto) {
    return this.svc.listPublic(id);
  }
}

// ─── Admin ────────────────────────────────────────────────────────────────────

@ApiTags("Admin / Product Sections")
@ApiBearerAuth()
@Controller("admin/products/:id/sections")
export class AdminProductSectionsController {
  constructor(private readonly svc: ProductSectionsService) {}

  @Get()
  @Roles(...ADMIN_READ)
  @ApiDoc("All sections for a product (admin, includes drafts)", { errors: [404] })
  list(@Param() { id }: IdParamDto) {
    return this.svc.listAdmin(id);
  }

  @Post()
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Create a new section", { status: 201, errors: [400, 404] })
  create(@Param() { id }: IdParamDto, @Body() dto: UpsertSectionDto) {
    return this.svc.createSection(id, dto);
  }

  @Post("copy")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Copy live sections from another product onto this one", { status: 201, errors: [400, 404] })
  copy(@Param() { id }: IdParamDto, @Body() dto: CopySectionsDto) {
    return this.svc.copySections(id, dto);
  }

  @Put(":sectionId")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Update a section (live write — overwrites immediately)", { errors: [400, 404] })
  update(@Param() { id, sectionId }: { id: string; sectionId: string }, @Body() dto: UpsertSectionDto) {
    return this.svc.updateSection(id, sectionId, dto);
  }

  @Delete(":sectionId")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Delete a section", { errors: [404] })
  remove(@Param() { id, sectionId }: { id: string; sectionId: string }) {
    return this.svc.deleteSection(id, sectionId);
  }

  @Post("reorder")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Reorder sections by providing ordered ID array", { errors: [400, 404] })
  reorder(@Param() { id }: IdParamDto, @Body() dto: ReorderSectionsDto) {
    return this.svc.reorderSections(id, dto);
  }

  @Put(":sectionId/draft")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Save an autosave draft for a section", { errors: [400, 404] })
  saveDraft(@Param() { id, sectionId }: { id: string; sectionId: string }, @Body() dto: UpsertSectionDto) {
    return this.svc.saveDraft(id, sectionId, dto);
  }

  @Post(":sectionId/publish")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Promote the draft of a section to live", { errors: [404] })
  publishDraft(@Param() { id, sectionId }: { id: string; sectionId: string }) {
    return this.svc.publishDraft(id, sectionId);
  }

  @Get(":sectionId/preview-token")
  @Roles(...ADMIN_READ)
  @ApiDoc("Generate a short-lived signed token for previewing a section draft in the storefront")
  previewToken(@Param() { sectionId }: { sectionId: string }) {
    return { token: this.svc.generatePreviewToken(sectionId) };
  }
}

// ─── Public preview ───────────────────────────────────────────────────────────

@ApiTags("Products")
@Public()
@Controller("product-sections/preview")
export class ProductSectionPreviewController {
  constructor(private readonly svc: ProductSectionsService) {}

  @Get(":token")
  @ApiDoc("Fetch section data for a draft preview (token-authenticated, TTL 10 min)")
  findByPreviewToken(@Param("token") token: string) {
    return this.svc.findByPreviewToken(token);
  }
}

// ─── Templates ────────────────────────────────────────────────────────────────

@ApiTags("Admin / Section Templates")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/section-templates")
export class AdminSectionTemplatesController {
  constructor(private readonly svc: ProductSectionsService) {}

  @Get()
  @ApiDoc("List all reusable section templates")
  list() {
    return this.svc.listTemplates();
  }

  @Post()
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Create a reusable section template", { status: 201, errors: [400] })
  create(@Body() dto: CreateTemplateDto) {
    return this.svc.createTemplate(dto);
  }

  @Delete(":id")
  @Roles(...ADMIN_WRITE)
  @ApiDoc("Delete a section template", { errors: [404] })
  remove(@Param() { id }: IdParamDto) {
    return this.svc.deleteTemplate(id);
  }
}
