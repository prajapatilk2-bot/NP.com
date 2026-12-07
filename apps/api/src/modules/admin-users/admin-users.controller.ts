import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { AdminUsersService } from "./admin-users.service";
import { AdminUserQueryDto, CreateAdminUserDto, UpdateAdminUserDto } from "./dto/admin-users.dto";

@ApiTags("Admin / Team")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin/team")
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Get()
  @ApiDoc("List all admin users (ADMIN+)", { errors: [401, 403] })
  list(@Query() query: AdminUserQueryDto) {
    return this.adminUsers.list(query);
  }

  @Get(":id")
  @ApiDoc("Get a single admin user", { errors: [401, 403, 404] })
  findOne(@Param() { id }: IdParamDto) {
    return this.adminUsers.findOne(id);
  }

  @Post()
  @ApiDoc("Create a new admin user. SUPER_ADMIN can create any role; ADMIN can create MANAGER/VIEWER only.", {
    status: 201,
    errors: [400, 401, 403, 409],
  })
  create(@Body() dto: CreateAdminUserDto, @CurrentUser() actor: AuthUser) {
    return this.adminUsers.create(dto, actor);
  }

  @Patch(":id")
  @ApiDoc("Update admin user profile, role, permissions, or password", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateAdminUserDto, @CurrentUser() actor: AuthUser) {
    return this.adminUsers.update(id, dto, actor);
  }

  @Patch(":id/activate")
  @HttpCode(200)
  @ApiDoc("Reactivate a deactivated admin user", { errors: [400, 401, 403, 404] })
  activate(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.adminUsers.toggleActive(id, true, actor);
  }

  @Patch(":id/deactivate")
  @HttpCode(200)
  @ApiDoc("Deactivate an admin user (they can no longer log in)", { errors: [400, 401, 403, 404] })
  deactivate(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.adminUsers.toggleActive(id, false, actor);
  }

  @Delete(":id")
  @HttpCode(200)
  @ApiDoc("Permanently delete an admin user. Audit log entries are retained (FK nullified).", {
    errors: [400, 401, 403, 404],
  })
  remove(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthUser) {
    return this.adminUsers.remove(id, actor);
  }
}
