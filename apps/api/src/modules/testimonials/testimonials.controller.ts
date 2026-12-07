import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors, BadRequestException } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { Totp2faGuard } from "../../common/security/totp2fa.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AdminTestimonialsQueryDto, BulkApproveDto, BulkIdsDto, CreateTestimonialDto, CsvTextDto, PublicTestimonialsQueryDto, UpdateTestimonialDto } from "./dto/testimonials.dto";
import { TestimonialsCsvService } from "./testimonials-csv.service";
import { TestimonialsGoogleService } from "./testimonials-google.service";
import { TestimonialsRotationService } from "./testimonials-rotation.service";
import { TestimonialsService } from "./testimonials.service";

@ApiTags("Testimonials")
@Controller("testimonials")
export class TestimonialsController {
  constructor(private readonly svc: TestimonialsService) {}

  @Public() @Get("homepage") @ApiDoc("Featured, approved, unexpired testimonials for the homepage (Redis-cached 5 min)")
  homepage() { return this.svc.homepage(); }

  @Public() @Get("summary") @ApiDoc("Average rating + count over all approved testimonials")
  summary() { return this.svc.summary(); }

  @Public() @Get() @ApiDoc("Approved testimonials, paginated (?type, ?productId)", { errors: [400] })
  list(@Query() q: PublicTestimonialsQueryDto) { return this.svc.publicList(q); }
}

type CsvFile = { buffer: Buffer; size: number; originalname?: string };

@ApiTags("Admin / Testimonials")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/testimonials")
export class AdminTestimonialsController {
  constructor(
    private readonly svc: TestimonialsService, private readonly google: TestimonialsGoogleService,
    private readonly csv: TestimonialsCsvService, private readonly rotation: TestimonialsRotationService,
  ) {}

  private ctx(admin: AuthUser, req: Request) { return { actor: admin.id, ip: req.ip }; }
  private csvText(file: CsvFile | undefined, dto: CsvTextDto): string {
    if (file?.buffer) return file.buffer.toString("utf8");
    if (dto?.csvText) return dto.csvText;
    throw new BadRequestException("Upload a CSV file (field 'csv') or send { csvText }");
  }

  @Get() @ApiDoc("Testimonials (paginated; status, type, source, rating, productId, q)", { errors: [401, 403] })
  list(@Query() q: AdminTestimonialsQueryDto) { return this.svc.adminList(q); }

  @Get("stats") @ApiDoc("Totals: all, pending, featured, expiring in 24h, google", { errors: [401, 403] })
  stats() { return this.svc.stats(); }

  @Get("csv-template") @Header("Content-Type", "text/csv; charset=utf-8") @Header("Content-Disposition", 'attachment; filename="testimonials-template.csv"')
  @ApiDoc("CSV import template", { errors: [401, 403] })
  template() { return this.csv.template(); }

  @Roles(...ADMIN_WRITE) @Post("google-import") @HttpCode(200) @ApiDoc("Import up to 5 Google reviews as PENDING (needs API key + Place ID)", { errors: [400, 401, 403] })
  googleImport(@CurrentUser() a: AuthUser, @Req() req: Request) { return this.google.importFromGoogle(this.ctx(a, req)); }

  @Roles(...ADMIN_WRITE) @Post("google-import/preview") @HttpCode(200) @ApiDoc("Preview what a Google import would create (saves nothing)", { errors: [400, 401, 403] })
  googlePreview() { return this.google.preview(); }

  @Roles(...ADMIN_WRITE) @Post("google-test") @HttpCode(200) @ApiDoc("Test the Google Places connection (place name + rating)", { errors: [400, 401, 403] })
  googleTest() { return this.google.test(); }

  @Roles(...ADMIN_WRITE) @Post("csv-import") @HttpCode(200) @UseInterceptors(FileInterceptor("csv", { limits: { fileSize: 1_000_000, files: 1 } }))
  @ApiDoc("Bulk import testimonials from CSV (multipart field 'csv' or JSON { csvText }); always PENDING", { errors: [400, 401, 403] })
  csvImport(@UploadedFile() file: CsvFile | undefined, @Body() dto: CsvTextDto, @CurrentUser() a: AuthUser, @Req() req: Request) {
    return this.csv.import(this.csvText(file, dto), this.ctx(a, req));
  }

  @Roles(...ADMIN_WRITE) @Post("csv-import/preview") @HttpCode(200) @UseInterceptors(FileInterceptor("csv", { limits: { fileSize: 1_000_000, files: 1 } }))
  @ApiDoc("Preview the first 10 rows + row errors (saves nothing)", { errors: [400, 401, 403] })
  csvPreview(@UploadedFile() file: CsvFile | undefined, @Body() dto: CsvTextDto, @CurrentUser() a: AuthUser, @Req() req: Request) {
    return this.csv.preview(this.csvText(file, dto), this.ctx(a, req));
  }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Post("bulk-approve") @HttpCode(200) @ApiDoc("Approve by ids and/or all PENDING with rating ≥ minRating", { errors: [400, 401, 403] })
  bulkApprove(@Body() dto: BulkApproveDto) { return this.svc.bulkApprove(dto); }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Post("bulk-reject") @HttpCode(200) @ApiDoc("Reject many", { errors: [400, 401, 403] })
  bulkReject(@Body() dto: BulkIdsDto) { return this.svc.bulkReject(dto.ids); }

  @Roles(...ADMIN_WRITE) @Post("bulk-delete") @HttpCode(200) @ApiDoc("Delete many", { errors: [400, 401, 403] })
  bulkDelete(@Body() dto: BulkIdsDto) { return this.svc.bulkDelete(dto.ids); }

  @Roles(...ADMIN_WRITE) @Post("rotate") @HttpCode(200) @ApiDoc("Run the rotation now (expire featured testimonials past their window)", { errors: [401, 403] })
  rotate() { return this.rotation.expireOldFeatured(); }

  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create a testimonial manually (default PENDING)", { errors: [400, 401, 403] })
  create(@Body() dto: CreateTestimonialDto, @CurrentUser() a: AuthUser, @Req() req: Request) { return this.svc.create(dto, this.ctx(a, req)); }

  @Get(":id") @ApiDoc("One testimonial", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) { return this.svc.get(id); }

  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Partial update", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateTestimonialDto, @CurrentUser() a: AuthUser, @Req() req: Request) { return this.svc.update(id, dto, this.ctx(a, req)); }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Patch(":id/approve") @ApiDoc("Approve (features on homepage if rating ≥ min)", { errors: [401, 403, 404] })
  approve(@Param() { id }: IdParamDto) { return this.svc.approve(id); }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Patch(":id/reject") @ApiDoc("Reject (removes from homepage)", { errors: [401, 403, 404] })
  reject(@Param() { id }: IdParamDto) { return this.svc.reject(id); }

  @Roles(...ADMIN_WRITE) @Patch(":id/pin") @ApiDoc("Pin to the homepage permanently", { errors: [401, 403, 404] })
  pin(@Param() { id }: IdParamDto) { return this.svc.pin(id); }

  @Roles(...ADMIN_WRITE) @Patch(":id/unpin") @ApiDoc("Remove from the homepage", { errors: [401, 403, 404] })
  unpin(@Param() { id }: IdParamDto) { return this.svc.unpin(id); }

  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Delete", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto) { return this.svc.remove(id); }
}
