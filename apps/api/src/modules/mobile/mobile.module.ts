import { Module } from "@nestjs/common";
import { CategoriesModule } from "../categories/categories.module";
import { CmsModule } from "../cms/cms.module";
import { ProductsModule } from "../products/products.module";
import { RecommendationsModule } from "../recommendations/recommendations.module";
import { MobileController } from "./mobile.controller";
import { MobileService } from "./mobile.service";

@Module({ imports: [CmsModule, CategoriesModule, ProductsModule, RecommendationsModule], controllers: [MobileController], providers: [MobileService] })
export class MobileModule {}
