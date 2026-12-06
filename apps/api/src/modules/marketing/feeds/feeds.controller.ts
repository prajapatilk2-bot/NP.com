import { Controller, Get, Header } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { Public } from "../../../common/decorators/public.decorator";
import { FeedsService } from "./feeds.service";

@ApiTags("Feeds")
@Public()
@Controller("feeds")
export class FeedsController {
  constructor(private readonly feeds: FeedsService) {}

  @Get("pinterest-catalog.json") @Header("Cache-Control", "public, max-age=3600")
  @ApiDoc("Pinterest catalog feed (active, in-stock products; cached 1 hour)")
  pinterest() { return this.feeds.pinterest(); }

  @Get("google-shopping.xml") @Header("Content-Type", "application/xml; charset=utf-8") @Header("Cache-Control", "public, max-age=3600")
  @ApiDoc("Google Merchant Center RSS 2.0 feed — one item per active in-stock variant (cached 1 hour)")
  xml() { return this.feeds.googleShoppingXml(); }

  @Get("google-shopping.json") @Header("Cache-Control", "public, max-age=3600")
  @ApiDoc("Same data as the Google Shopping feed, as JSON")
  json() { return this.feeds.googleShoppingItems().then((items) => ({ items })); }
}
