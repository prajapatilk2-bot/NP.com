import { Module } from "@nestjs/common";
import { MembershipsAdminController } from "./memberships.controller";
import { MembershipsPublicController } from "./memberships.controller";
import { MembershipsService } from "./memberships.service";

@Module({
  controllers: [MembershipsAdminController, MembershipsPublicController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
