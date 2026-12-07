import { Module } from "@nestjs/common";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { AdminSettingsController, PublicSettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({ imports: [IntegrationsModule, WhatsAppModule], controllers: [AdminSettingsController, PublicSettingsController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
