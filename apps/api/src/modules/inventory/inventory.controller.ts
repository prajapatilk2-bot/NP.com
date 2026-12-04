import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { PaginationDto } from "../../common/dto/pagination.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { AdjustStockDto, CreateWarehouseDto, InventoryQueryDto, UpdateWarehouseDto } from "./dto/inventory.dto";
import { InventoryService } from "./inventory.service";

@ApiTags("Admin / Inventory")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin")
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get("inventory")
  @ApiDoc("List stock rows (filters: lowStock, warehouseId, search)", { errors: [401, 403] })
  list(@Query() q: InventoryQueryDto) {
    return this.inventory.list(q);
  }

  @Get("inventory/low-stock")
  @ApiDoc("Variants whose available stock is below lowStockThreshold", { errors: [401, 403] })
  lowStock(@Query() q: PaginationDto) {
    return this.inventory.lowStock(q as InventoryQueryDto);
  }

  @Roles(...ADMIN_WRITE) @Patch("inventory/:variantId/adjust")
  @ApiDoc("Adjust stock by a signed amount (audited)", { errors: [400, 401, 403, 404, 409] })
  adjust(@Param("variantId") variantId: string, @Body() dto: AdjustStockDto, @CurrentUser() user: AuthUser) {
    return this.inventory.adjust(variantId, dto, user.id);
  }

  @Get("warehouses")
  @ApiDoc("List warehouses", { errors: [401, 403] })
  warehouses() {
    return this.inventory.listWarehouses();
  }

  @Roles(...ADMIN_WRITE) @Post("warehouses")
  @ApiDoc("Create a warehouse", { status: 201, errors: [400, 401, 403] })
  createWarehouse(@Body() dto: CreateWarehouseDto) {
    return this.inventory.createWarehouse(dto);
  }

  @Roles(...ADMIN_WRITE) @Patch("warehouses/:id")
  @ApiDoc("Update a warehouse", { errors: [400, 401, 403, 404] })
  updateWarehouse(@Param() { id }: IdParamDto, @Body() dto: UpdateWarehouseDto) {
    return this.inventory.updateWarehouse(id, dto);
  }
}
