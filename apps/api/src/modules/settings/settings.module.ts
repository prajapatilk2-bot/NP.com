import { Module } from "@nestjs/common";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { AdminSettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({ imports: [IntegrationsModule, WhatsAppModule], controllers: [AdminSettingsController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
