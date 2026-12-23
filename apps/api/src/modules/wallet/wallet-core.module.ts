import { Module } from "@nestjs/common";
import { SmsModule } from "../sms/sms.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { WalletLedgerService } from "./wallet-ledger.service";
import { WalletTopupSettlementService } from "./wallet-topup-settlement.service";
import { WalletNotifier } from "./wallet.notifier";

/** Ledger + settlement, importable by Payments / Orders / Shipping / Birthday without pulling in the wallet controllers (no circular imports). */
@Module({ imports: [WhatsAppModule, SmsModule], providers: [WalletLedgerService, WalletNotifier, WalletTopupSettlementService], exports: [WalletLedgerService, WalletNotifier, WalletTopupSettlementService] })
export class WalletCoreModule {}
