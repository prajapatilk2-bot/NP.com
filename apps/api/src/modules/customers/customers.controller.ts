import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { OwnershipGuard, Owns } from "../../common/security/ownership.guard";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { CustomersService } from "./customers.service";
import { AddWishlistDto, AdminCustomerQueryDto, ChangePasswordDto, CreateAddressDto, ProductIdParamDto, UpdateAddressDto, UpdateProfileDto } from "./dto/customer.dto";

@ApiTags("Customers")
@ApiBearerAuth()
@Controller("customers/me")
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiDoc("Full profile", { errors: [401, 403] })
  profile(@CurrentCustomer() u: AuthUser) {
    return this.customers.profile(u.id);
  }

  @Patch()
  @ApiDoc("Update name / phone", { errors: [400, 401, 403, 409] })
  update(@CurrentCustomer() u: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.customers.updateProfile(u.id, dto);
  }

  @Patch("password")
  @ApiDoc("Change password (signs out other sessions)", { errors: [400, 401, 403] })
  password(@CurrentCustomer() u: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.customers.changePassword(u.id, dto);
  }

  @Get("addresses")
  @ApiDoc("List saved addresses", { errors: [401, 403] })
  addresses(@CurrentCustomer() u: AuthUser) {
    return this.customers.listAddresses(u.id);
  }

  @Post("addresses")
  @ApiDoc("Add an address", { status: 201, errors: [400, 401, 403] })
  addAddress(@CurrentCustomer() u: AuthUser, @Body() dto: CreateAddressDto) {
    return this.customers.createAddress(u.id, dto);
  }

  // "default" sub-route is a PATCH on :id/default, so no clash with PATCH :id.
  @UseGuards(OwnershipGuard) @Owns("address") @Patch("addresses/:id/default")
  @ApiDoc("Make an address the default", { errors: [401, 403, 404] })
  setDefault(@CurrentCustomer() u: AuthUser, @Param() { id }: IdParamDto) {
    return this.customers.setDefaultAddress(u.id, id);
  }

  @UseGuards(OwnershipGuard) @Owns("address") @Patch("addresses/:id")
  @ApiDoc("Update an address", { errors: [400, 401, 403, 404] })
  updateAddress(@CurrentCustomer() u: AuthUser, @Param() { id }: IdParamDto, @Body() dto: UpdateAddressDto) {
    return this.customers.updateAddress(u.id, id, dto);
  }

  @UseGuards(OwnershipGuard) @Owns("address") @Delete("addresses/:id")
  @ApiDoc("Delete an address", { errors: [401, 403, 404] })
  deleteAddress(@CurrentCustomer() u: AuthUser, @Param() { id }: IdParamDto) {
    return this.customers.deleteAddress(u.id, id);
  }

  @Get("wishlist")
  @ApiDoc("Wishlist", { errors: [401, 403] })
  wishlist(@CurrentCustomer() u: AuthUser) {
    return this.customers.wishlist(u.id);
  }

  @Post("wishlist")
  @ApiDoc("Add a product to the wishlist (idempotent)", { status: 201, errors: [400, 401, 403, 404] })
  addWishlist(@CurrentCustomer() u: AuthUser, @Body() dto: AddWishlistDto) {
    return this.customers.addToWishlist(u.id, dto.productId);
  }

  @Delete("wishlist/:productId")
  @ApiDoc("Remove a product from the wishlist", { errors: [401, 403] })
  removeWishlist(@CurrentCustomer() u: AuthUser, @Param() { productId }: ProductIdParamDto) {
    return this.customers.removeFromWishlist(u.id, productId);
  }
}

@ApiTags("Admin / Customers")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/customers")
export class AdminCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiDoc("List customers (search, createdFrom, createdTo)", { errors: [400, 401, 403] })
  list(@Query() q: AdminCustomerQueryDto) {
    return this.customers.adminList(q);
  }

  @Get(":id")
  @ApiDoc("Customer profile + order summary + lifetime value", { errors: [401, 403, 404] })
  detail(@Param() { id }: IdParamDto) {
    return this.customers.adminDetail(id);
  }
}
