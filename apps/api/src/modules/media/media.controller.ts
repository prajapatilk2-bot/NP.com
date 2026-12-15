import { Controller, Get, Post, Delete, HttpCode, Param, Body, Query, UseInterceptors, UploadedFile, ParseIntPipe, DefaultValuePipe, Req } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Roles } from "../../common/decorators/roles.decorator";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { MediaKind } from "@nutropact/database";
import { MediaService } from "./media.service";
import { UpdateMediaMetaDto } from "./dto/media-meta.dto";

@Roles(...ADMIN_READ)
@Controller("admin/media")
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  list(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query("pageSize", new DefaultValuePipe(48), ParseIntPipe) pageSize: number,
    @Query("kind") kind?: MediaKind,
    @Query("q") q?: string,
  ) {
    return this.media.list(page, Math.min(pageSize, 100), kind, q?.slice(0, 100));
  }

  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.media.findById(id);
  }

  @Roles(...ADMIN_WRITE) @Post("upload")
  @UseInterceptors(FileInterceptor("file"))
  async upload(@UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined, @Req() req: { user?: { id?: string } }) {
    if (!file) throw new Error("No file provided");
    return this.media.upload(file.buffer, file.originalname, file.mimetype, file.size, req.user?.id);
  }

  @Roles(...ADMIN_WRITE) @Post("link")
  async link(@Body() body: { url: string; alt?: string }, @Req() req: { user?: { id?: string } }) {
    return this.media.linkExternal(body.url, body.alt, req.user?.id);
  }

  @Roles(...ADMIN_WRITE) @Post(":id/meta") @HttpCode(200)
  updateMeta(@Param("id") id: string, @Body() body: UpdateMediaMetaDto) {
    return this.media.updateMeta(id, body);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id")
  delete(@Param("id") id: string) {
    return this.media.delete(id);
  }
}
