import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { Public } from "../../../common/decorators/public.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { IdParamDto } from "../../../common/dto/id-param.dto";
import { AdminBlogQueryDto, BlogListQueryDto, CreateBlogDto, ImportBlogDto, ImportPreviewDto, UpdateBlogDto } from "../dto/blog.dto";
import { BlogService } from "./blog.service";

@ApiTags("Blog")
@Public()
@Controller("blog")
export class BlogController {
  constructor(private readonly blog: BlogService) {}

  @Get() @ApiDoc("Published posts (no content). Filters: tag, search")
  list(@Query() q: BlogListQueryDto) { return this.blog.publicList(q); }

  @Get(":slug") @ApiDoc("A published post with full content (increments the view counter in the background)", { errors: [404] })
  get(@Param("slug") slug: string) { return this.blog.publicGet(slug.slice(0, 200)); }
}

@ApiTags("Admin / Blog")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/blog")
export class AdminBlogController {
  constructor(private readonly blog: BlogService) {}

  @Get() @ApiDoc("All posts, any status (paginated)", { errors: [401, 403] })
  list(@Query() q: AdminBlogQueryDto) { return this.blog.adminList(q); }

  @Get("import/preview") @ApiDoc("Preview a Notion page (title + excerpt); nothing is saved", { errors: [401, 403, 422] })
  preview(@Query() q: ImportPreviewDto) { return this.blog.preview(q.notionApiKey, q.notionPageId); }

  @Roles(...ADMIN_WRITE) @Post("import") @HttpCode(201)
  @ApiDoc("Import from Markdown, WordPress or Notion. Always creates a DRAFT; failures return 422", { errors: [400, 401, 403, 422] })
  import(@Body() dto: ImportBlogDto) { return this.blog.import(dto); }

  @Get(":id") @ApiDoc("One post (any status)", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) { return this.blog.adminGet(id); }

  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create a post (slug generated when empty)", { errors: [400, 401, 403] })
  create(@Body() dto: CreateBlogDto) { return this.blog.create(dto); }

  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update a post", { errors: [400, 401, 403, 404, 409] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateBlogDto) { return this.blog.update(id, dto); }

  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Archive a post (soft delete)", { errors: [401, 403, 404] })
  archive(@Param() { id }: IdParamDto) { return this.blog.archive(id); }
}
