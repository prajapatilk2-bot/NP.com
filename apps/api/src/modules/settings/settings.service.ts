import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { maskPlain } from "../../common/crypto/encryption";
import { isSensitiveKey } from "../../common/security/sensitive-keys";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { toJson } from "../../common/utils/json.util";
import { AISENSY_CAMPAIGN_KEY, ENUM_KEYS } from "../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../common/providers/provider-settings.service";
import { WhatsAppConfigService } from "../whatsapp/whatsapp-config.service";
import { IntegrationConfigService } from "../integrations/integration-config.service";
import { AuditLogQueryDto } from "./dto/settings.dto";
import { SECRET_KEYS, SECRET_MASK, SETTING_KEYS, type SettingKey } from "./settings.constants";

const isKey = (k: string): k is SettingKey => (SETTING_KEYS as readonly string[]).includes(k) || AISENSY_CAMPAIGN_KEY.test(k);
const isSecret = (k: string) => (SECRET_KEYS as readonly string[]).includes(k) || isSensitiveKey(k);
/** A value starting with the mask dots is the UI echoing back what it was shown → "unchanged". */
const isMasked = (v: unknown) => typeof v === "string" && v.startsWith(SECRET_MASK);

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaClient, private readonly integrationConfig: IntegrationConfigService, private readonly whatsappConfig: WhatsAppConfigService, private readonly audit: SecurityAuditService, private readonly providerSettings: ProviderSettingsService) {}

  /** Masked value ("••••••••" + last 4) for one key. The decrypted value is never returned over HTTP. */
  async getMasked(key: string): Promise<string> {
    const row = await this.prisma.settings.findUnique({ where: { key } });
    return row?.value ? (isSecret(key) ? maskPlain(row.value) : row.value) : "";
  }

  /** { key: value } for every known key ("" when unset). Secrets are masked when set, "" when not. */
  async getAll(): Promise<Record<string, string>> {
    const rows = await this.prisma.settings.findMany({ where: { OR: [{ key: { in: [...SETTING_KEYS] } }, { key: { startsWith: "whatsapp.aisensy_" } }] } });
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    const dynamic = rows.map((r) => r.key).filter((k) => AISENSY_CAMPAIGN_KEY.test(k));
    return Object.fromEntries([...SETTING_KEYS, ...dynamic].map((k) => {
      const v = byKey.get(k) ?? "";
      return [k, isSecret(k) && v ? maskPlain(v) : v];
    }));
  }

  async update(values: Record<string, unknown>, adminId: string, ip?: string) {
    const entries = Object.entries(values);
    const unknown = entries.filter(([k]) => !isKey(k)).map(([k]) => k);
    if (unknown.length) throw new BadRequestException(`Unknown setting key(s): ${unknown.join(", ")}`);
    const bad = entries.filter(([, v]) => typeof v !== "string" || v.length > 500).map(([k]) => k);
    if (bad.length) throw new BadRequestException(`Values must be strings up to 500 characters: ${bad.join(", ")}`);

    const badEnum = entries.flatMap(([k, v]) => { const allowed = ENUM_KEYS[k]; return allowed && v !== "" && !allowed.includes(String(v).toLowerCase()) ? [`${k} (allowed: ${allowed.join(", ")})`] : []; });
    if (badEnum.length) throw new BadRequestException(`Invalid value for: ${badEnum.join("; ")}`);
    const badWati = entries.find(([k, v]) => k === "whatsapp.wati_endpoint" && v !== "" && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*\.wati\.io(\/[A-Za-z0-9_\-./]*)?$/i.test(String(v)));
    if (badWati) throw new BadRequestException("whatsapp.wati_endpoint must be a *.wati.io address (e.g. live-mt-server.wati.io/12345)");

    // A secret sent back as the mask (or blank) means "unchanged" — the UI never sees the real value.
    const writes = (entries as [SettingKey, string][]).filter(([k, v]) => !(isSecret(k) && (isMasked(v) || v === "")));
    const numeric = writes.filter(([k, v]) => k.startsWith("shipping.") && !(v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0)));
    if (numeric.length) throw new BadRequestException(`Shipping values must be non-negative numbers: ${numeric.map(([k]) => k).join(", ")}`);

    await this.prisma.$transaction([
      ...writes.map(([key, value]) => this.prisma.settings.upsert({ where: { key }, create: { key, value }, update: { value } })),
      this.prisma.auditLog.create({
        data: {
          adminUserId: adminId, action: "SETTINGS_UPDATE", entity: "Settings", ipAddress: ip,
          // Secret values are never logged; only the fact that they changed.
          after: toJson(Object.fromEntries(writes.map(([k, v]) => [k, isSecret(k) ? "[changed]" : v]))),
        },
      }),
    ]);
    this.audit.log("ADMIN_ACTION", { actor: adminId, actorType: "admin", ip, metadata: { action: "SETTINGS_UPDATE", keys: writes.map(([k]) => k) } });
    if (writes.some(([k]) => k.startsWith("integration."))) this.integrationConfig.invalidate(); // new credentials apply immediately
    if (writes.some(([k]) => k.startsWith("whatsapp."))) this.whatsappConfig.invalidate();
    this.providerSettings.invalidate(); // payment / sms / whatsapp-provider selectors and credentials apply immediately
    return this.getAll();
  }

  async auditLogs(q: AuditLogQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.adminUserId ? { adminUserId: q.adminUserId } : {}),
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.dateFrom || q.dateTo ? { createdAt: { ...(q.dateFrom ? { gte: q.dateFrom } : {}), ...(q.dateTo ? { lte: q.dateTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, include: { adminUser: { select: { id: true, email: true, firstName: true, lastName: true } } } }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async auditFilters() {
    const [admins, entities] = await Promise.all([
      this.prisma.adminUser.findMany({ select: { id: true, email: true, firstName: true, lastName: true }, orderBy: { email: "asc" } }),
      this.prisma.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
    ]);
    return { admins, entities: entities.map((e) => e.entity) };
  }
}
