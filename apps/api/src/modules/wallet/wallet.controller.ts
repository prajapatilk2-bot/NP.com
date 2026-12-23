import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_ONLY, ADMIN_READ } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { AdjustWalletDto, AdminLedgerQueryDto, CreateTopupDto, DashboardQueryDto, FreezeWalletDto, LedgerQueryDto, TopupIdParamDto, UpdateWalletSettingsDto, VerifyTopupDto, WalletJobParamDto } from "./dto/wallet.dto";
import { WalletLedgerService } from "./wallet-ledger.service";
import { WalletRewardsService } from "./wallet-rewards.service";
import { WalletTopupService } from "./wallet-topup.service";
import { WalletService } from "./wallet.service";

const origin = (req: Request) => `${req.protocol}://${req.get("host") ?? ""}`;

/** The signed-in customer's NutroPact Cash. */
@ApiTags("Wallet")
@ApiBearerAuth()
@Controller("wallet/me")
export class WalletController {
  constructor(private readonly wallet: WalletService, private readonly topups: WalletTopupService) {}

  @Get()
  @ApiDoc("Balances (cash + promo), promo expiry dates, top-up limits and referral code", { errors: [401, 403] })
  summary(@CurrentCustomer() u: AuthUser) { return this.wallet.summary(u.id); }

  @Get("transactions")
  @ApiDoc("Ledger history (filter by type, cash/promo, credit/debit, date range)", { errors: [400, 401, 403] })
  transactions(@CurrentCustomer() u: AuthUser, @Query() q: LedgerQueryDto) { return this.wallet.transactions(u.id, q); }

  @Post("topups")
  @RateLimit({ bucket: "wallet-topup", limit: 10, windowMs: 15 * 60 * 1000 })
  @ApiDoc("Start adding money: opens a payment on the active gateway for the amount (bonus fixed server-side)", { status: 201, errors: [400, 401, 403, 409, 503] })
  createTopup(@CurrentCustomer() u: AuthUser, @Body() dto: CreateTopupDto, @Req() req: Request) { return this.topups.create(u.id, dto.amountPaise, origin(req)); }

  @Post("topups/verify") @HttpCode(200)
  @RateLimit({ bucket: "wallet-topup-verify", limit: 30, windowMs: 15 * 60 * 1000 })
  @ApiDoc("Browser callback after paying (Razorpay signature / Cashfree server check). Credits once; safe to repeat", { errors: [400, 401, 403, 404] })
  verifyTopup(@CurrentCustomer() u: AuthUser, @Body() dto: VerifyTopupDto) { return this.topups.verify(u.id, dto); }

  @Get("topups/:topupId")
  @ApiDoc("Top-up status (redirect gateways settle via their signed return / webhook)", { errors: [401, 403, 404] })
  topupStatus(@CurrentCustomer() u: AuthUser, @Param() { topupId }: TopupIdParamDto) { return this.topups.status(u.id, topupId); }
}

@ApiTags("Admin / Wallet")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/wallet")
export class AdminWalletController {
  constructor(private readonly wallet: WalletService, private readonly ledger: WalletLedgerService, private readonly rewards: WalletRewardsService) {}

  @Get("settings")
  @ApiDoc("Wallet settings (stored on the WALLET payment method)", { errors: [401, 403] })
  settings() { return this.wallet.getSettings(); }

  @Put("settings") @Roles(...ADMIN_ONLY)
  @ApiDoc("Save wallet settings (full object, validated); audit-logged", { errors: [400, 401, 403] })
  saveSettings(@Body() dto: UpdateWalletSettingsDto, @CurrentUser() admin: AuthUser) { return this.wallet.updateSettings(dto, admin); }

  @Get("dashboard")
  @ApiDoc("Liability (cash + promo), top-ups, cashback, refunds, expired, top balances, reconciliation", { errors: [401, 403] })
  dashboard(@Query() q: DashboardQueryDto) { return this.wallet.dashboard(q.from, q.to); }

  @Get("transactions")
  @ApiDoc("Ledger across all customers", { errors: [400, 401, 403] })
  transactions(@Query() q: AdminLedgerQueryDto) { return this.wallet.ledgerPage(q, true); }

  @Get("export.csv") @Header("Content-Type", "text/csv; charset=utf-8") @Header("Content-Disposition", 'attachment; filename="nutropact-cash-ledger.csv"')
  @ApiDoc("Ledger CSV export (same filters, max 50,000 rows)", { errors: [400, 401, 403] })
  export(@Query() q: AdminLedgerQueryDto) { return this.wallet.exportCsv(q); }

  @Get("reconcile")
  @ApiDoc("Check every wallet: balance = ledger sum, promo balance = unspent promo credits", { errors: [401, 403] })
  reconcile() { return this.ledger.reconcile(); }

  @Post("jobs/:job/run") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @ApiDoc("Run a scheduled wallet job now (cashback, referral, expiry, expiry-reminders). Idempotent", { errors: [400, 401, 403] })
  runJob(@Param() { job }: WalletJobParamDto) { return this.rewards.run(job); }
}

@ApiTags("Admin / Wallet")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/customers/:id/wallet")
export class AdminCustomerWalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  @ApiDoc("A customer's wallet: balances, status, top-ups, audit log, reconciliation", { errors: [401, 403, 404] })
  get(@Param() { id }: IdParamDto) { return this.wallet.adminCustomerWallet(id); }

  @Get("transactions")
  @ApiDoc("A customer's ledger", { errors: [400, 401, 403] })
  transactions(@Param() { id }: IdParamDto, @Query() q: LedgerQueryDto) { return this.wallet.ledgerPage({ ...q, customerId: id }, true); }

  @Post("adjust") @Roles(...ADMIN_ONLY)
  @RateLimit({ bucket: "wallet-adjust", limit: 30, windowMs: 15 * 60 * 1000 })
  @ApiDoc("Manual credit / debit with a mandatory reason (ADMIN up to the configured limit, SUPER_ADMIN unlimited)", { status: 201, errors: [400, 401, 403, 404, 409] })
  adjust(@Param() { id }: IdParamDto, @Body() dto: AdjustWalletDto, @CurrentUser() admin: AuthUser) { return this.wallet.adjust(id, dto, admin); }

  @Post("freeze") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @ApiDoc("Freeze: the customer can't spend or top up (refunds still come in)", { errors: [400, 401, 403, 404] })
  freeze(@Param() { id }: IdParamDto, @Body() dto: FreezeWalletDto, @CurrentUser() admin: AuthUser) { return this.wallet.setFrozen(id, true, dto.reason, admin); }

  @Post("unfreeze") @HttpCode(200) @Roles(...ADMIN_ONLY)
  @ApiDoc("Unfreeze", { errors: [401, 403, 404] })
  unfreeze(@Param() { id }: IdParamDto, @CurrentUser() admin: AuthUser) { return this.wallet.setFrozen(id, false, undefined, admin); }
}
