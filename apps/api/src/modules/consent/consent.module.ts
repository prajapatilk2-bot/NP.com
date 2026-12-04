import { Module } from "@nestjs/common";
import { AdminConsentController, ConsentController } from "./consent.controller";
import { ConsentService } from "./consent.service";

@Module({ controllers: [ConsentController, AdminConsentController], providers: [ConsentService], exports: [ConsentService] })
export class ConsentModule {}
