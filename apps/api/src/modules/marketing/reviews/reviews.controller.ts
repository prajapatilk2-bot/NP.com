import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { Totp2faGuard } from "../../../common/security/totp2fa.guard";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { CurrentCustomer } from "../../../common/decorators/current-user.decorator";
import { Public } from "../../../common/decorators/public.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { IdParamDto } from "../../../common/dto/id-param.dto";
import { RateLimit } from "../../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../../common/types/auth-user";
import { AdminReviewsQueryDto, CreateReviewDto, ReplyReviewDto, ReviewListQueryDto } from "../dto/reviews.dto";
import { ReviewsService } from "./reviews.service";

@ApiTags("Reviews")
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public() @Get("products/:id/reviews")
  @ApiDoc("Approved reviews + rating aggregate for a product (id or slug)", { errors: [404] })
  list(@Param() { id }: IdParamDto, @Query() q: ReviewListQueryDto) { return this.reviews.list(id, q); }

  @Post("products/:id/reviews") @RateLimit({ bucket: "review-create", limit: 10, windowMs: 3_600_000 })
  @ApiBearerAuth() @ApiDoc("Submit a review (PENDING until approved; one per customer per product)", { errors: [400, 401, 404, 409] })
  create(@Param() { id }: IdParamDto, @Body() dto: CreateReviewDto, @CurrentCustomer() c: AuthUser) { return this.reviews.create(id, c.id, dto); }

  @Post("reviews/:id/helpful") @HttpCode(200) @RateLimit({ bucket: "review-helpful", limit: 60, windowMs: 3_600_000 })
  @ApiBearerAuth() @ApiDoc("Mark a review as helpful", { errors: [401, 404] })
  helpful(@Param() { id }: IdParamDto, @CurrentCustomer() _c: AuthUser) { return this.reviews.helpful(id); }
}

@ApiTags("Admin / Reviews")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/reviews")
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get() @ApiDoc("Reviews (paginated; filters status, productId, rating, dateFrom, dateTo) with customer + product", { errors: [401, 403] })
  list(@Query() q: AdminReviewsQueryDto) { return this.reviews.adminList(q); }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Patch(":id/approve") @ApiDoc("Approve a review and recalculate product rating", { errors: [401, 403, 404] })
  approve(@Param() { id }: IdParamDto) { return this.reviews.approve(id); }

  @Roles(...ADMIN_WRITE) @UseGuards(Totp2faGuard) @Patch(":id/reject") @ApiDoc("Reject a review and recalculate product rating", { errors: [401, 403, 404] })
  reject(@Param() { id }: IdParamDto) { return this.reviews.reject(id); }

  @Roles(...ADMIN_WRITE) @Patch(":id/reply") @ApiDoc("Set the public admin reply", { errors: [400, 401, 403, 404] })
  reply(@Param() { id }: IdParamDto, @Body() dto: ReplyReviewDto) { return this.reviews.reply(id, dto.adminReply); }

  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Delete a review and recalculate product rating", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto) { return this.reviews.remove(id); }
}
