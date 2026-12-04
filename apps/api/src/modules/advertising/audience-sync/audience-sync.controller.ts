import { Controller, Get, NotFoundException, Param, Post, Query, HttpCode } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_WRITE } from "../../../common/constants/roles";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PaginationDto } from "../../../common/dto/pagination.dto";
import { SegmentIdParamDto, SyncParamDto } from "../dto/advertising.dto";
import { AudienceSyncService } from "./audience-sync.service";

@ApiTags("Admin / Advertising / Audience sync")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/advertising/segments")
export class AudienceSyncController {
  constructor(private readonly sync: AudienceSyncService) {}

  @Post(":segmentId/sync/:platform") @HttpCode(200)
  @ApiDoc("Push a segment's hashed, consented members to Meta (Custom Audience) or Google (Customer Match) and log the result: success | failed | skipped", { errors: [400, 401, 403, 404] })
  async run(@Param() { segmentId, platform }: SyncParamDto) {
    const r = await this.sync.syncSegmentToPlatform(segmentId, platform);
    if (r.status === "not_found") throw new NotFoundException("Segment not found");
    return { syncLogId: r.syncLogId, status: r.status, memberCount: r.memberCount, skippedNoConsent: r.skippedNoConsent, ...(r.message ? { message: r.message } : {}) };
  }

  @Get(":segmentId/sync-logs")
  @ApiDoc("Paginated sync logs of a segment", { errors: [400, 401, 403, 404] })
  logs(@Param() { segmentId }: SegmentIdParamDto, @Query() q: PaginationDto) {
    return this.sync.logs(segmentId, q);
  }
}
