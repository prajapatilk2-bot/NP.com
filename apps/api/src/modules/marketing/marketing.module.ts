import { Module } from "@nestjs/common";
import { AdminAdsController, AdsController } from "./ads/ads.controller";
import { AdsService } from "./ads/ads.service";
import { AdminBlogController, BlogController } from "./blog/blog.controller";
import { BlogImportService } from "./blog/blog-import.service";
import { BlogService } from "./blog/blog.service";
import { FeedsController } from "./feeds/feeds.controller";
import { FeedsService } from "./feeds/feeds.service";
import { TestimonialsModule } from "../testimonials/testimonials.module";
import { AdminReviewsController, ReviewsController } from "./reviews/reviews.controller";
import { ReviewsService } from "./reviews/reviews.service";

@Module({
  imports: [TestimonialsModule],
  controllers: [FeedsController, ReviewsController, AdminReviewsController, BlogController, AdminBlogController, AdsController, AdminAdsController],
  providers: [FeedsService, ReviewsService, BlogService, BlogImportService, AdsService],
})
export class MarketingModule {}
