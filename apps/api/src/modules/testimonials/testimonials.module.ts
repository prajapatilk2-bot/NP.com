import { Module } from "@nestjs/common";
import { IntegrationsModule } from "../integrations/integrations.module";
import { AdminTestimonialsController, TestimonialsController } from "./testimonials.controller";
import { TestimonialsCsvService } from "./testimonials-csv.service";
import { TestimonialsGoogleService } from "./testimonials-google.service";
import { TestimonialsRotationService } from "./testimonials-rotation.service";
import { TestimonialsService } from "./testimonials.service";

@Module({
  imports: [IntegrationsModule],
  controllers: [TestimonialsController, AdminTestimonialsController],
  providers: [TestimonialsService, TestimonialsRotationService, TestimonialsGoogleService, TestimonialsCsvService],
  exports: [TestimonialsService],
})
export class TestimonialsModule {}
