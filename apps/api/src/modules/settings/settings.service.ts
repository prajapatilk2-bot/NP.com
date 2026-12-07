import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { maskPlain } from "../../common/crypto/encryption";
import { isSensitiveKey } from "../../common/security/sensitive-keys";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { toJson } from "../../common/utils/json.util";
import { AISENSY_CAMPAIGN_KEY, ENUM_KEYS } from "../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../common/providers/provider-settings.service";
import { MailService } from "../../common/mail/mail.service";
import { WhatsAppConfigService } from "../whatsapp/whatsapp-config.service";
import { IntegrationConfigService } from "../integrations/integration-config.service";
import { AuditLogQueryDto } from "./dto/settings.dto";
import { FORMAT_RULES, maxLengthFor, NUMERIC_KEYS, NUMERIC_MAX, NUMERIC_MIN, PUBLIC_SETTING_KEYS, SECRET_KEYS, SECRET_MASK, SETTING_ENUMS, SETTING_KEYS, type SettingKey } from "./settings.constants";
import { parseSignupSchema } from "./signup-schema";

const isKey = (k: string): k is SettingKey => (SETTING_KEYS as readonly string[]).includes(k) || AISENSY_CAMPAIGN_KEY.test(k);
const isSecret = (k: string) => (SECRET_KEYS as readonly string[]).includes(k) || isSensitiveKey(k);
/** A value starting with the mask dots is the UI echoing back what it was shown → "unchanged". */
const isMasked = (v: unknown) => typeof v === "string" && v.startsWith(SECRET_MASK);

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaClient, private readonly integrationConfig: IntegrationConfigService, private readonly whatsappConfig: WhatsAppConfigService, private readonly audit: SecurityAuditService, private readonly providerSettings: ProviderSettingsService, private readonly mail: MailService) {}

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
    const notString = entries.filter(([, v]) => typeof v !== "string").map(([k]) => k);
    if (notString.length) throw new BadRequestException(`Values must be strings: ${notString.join(", ")}`);
    const tooLong = entries.filter(([k, v]) => (v as string).length > maxLengthFor(k)).map(([k]) => `${k} (max ${maxLengthFor(k)})`);
    if (tooLong.length) throw new BadRequestException(`Value too long: ${tooLong.join(", ")}`);
    // Exact-match enums (case-sensitive) for the Settings-page keys; "" means unset.
    const badExact = entries.flatMap(([k, v]) => { const allowed = SETTING_ENUMS[k]; return allowed && v !== "" && !allowed.includes(String(v)) ? [`${k} (allowed: ${allowed.join(", ")})`] : []; });
    if (badExact.length) throw new BadRequestException(`Invalid value for: ${badExact.join("; ")}`);
    const badFormat = entries.flatMap(([k, v]) => { const rule = FORMAT_RULES[k]; const msg = rule && v !== "" ? rule(String(v)) : null; return msg ? [`${k} ${msg}`] : []; });
    if (badFormat.length) throw new BadRequestException(badFormat.join("; "));

    const badEnum = entries.flatMap(([k, v]) => { const allowed = ENUM_KEYS[k]; return allowed && v !== "" && !allowed.includes(String(v).toLowerCase()) ? [`${k} (allowed: ${allowed.join(", ")})`] : []; });
    if (badEnum.length) throw new BadRequestException(`Invalid value for: ${badEnum.join("; ")}`);
    const badWati = entries.find(([k, v]) => k === "whatsapp.wati_endpoint" && v !== "" && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*\.wati\.io(\/[A-Za-z0-9_\-./]*)?$/i.test(String(v)));
    if (badWati) throw new BadRequestException("whatsapp.wati_endpoint must be a *.wati.io address (e.g. live-mt-server.wati.io/12345)");

    // A secret sent back as the mask (or blank) means "unchanged" — the UI never sees the real value.
    const writes = (entries as [SettingKey, string][]).filter(([k, v]) => !(isSecret(k) && (isMasked(v) || v === "")));
    const numeric = writes.filter(([k, v]) => NUMERIC_KEYS.includes(k) && !(v === "" || (Number.isFinite(Number(v)) && Number(v) >= (NUMERIC_MIN[k] ?? 0) && Number(v) <= (NUMERIC_MAX[k] ?? Number.MAX_SAFE_INTEGER))));
    if (numeric.length) throw new BadRequestException(`Must be non-negative numbers (within range): ${numeric.map(([k]) => k).join(", ")}`);
    const schemaWrite = writes.find(([k, v]) => k === "signup.form_schema" && v !== "");
    const schemaCheck = schemaWrite ? parseSignupSchema(schemaWrite[1]) : null;
    if (schemaCheck && !schemaCheck.ok) throw new BadRequestException(`signup.form_schema: ${schemaCheck.error}`);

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
    this.providerSettings.invalidate();
    if (writes.some(([k]) => k.startsWith("email."))) this.mail.invalidate(); // payment / sms / whatsapp-provider selectors and credentials apply immediately
    return this.getAll();
  }

  /** Whitelisted, non-secret settings for the storefront (no auth). Unset keys come back as "". */
  async getPublic(): Promise<Record<string, string>> {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: [...PUBLIC_SETTING_KEYS] } }, select: { key: true, value: true } });
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    return Object.fromEntries(PUBLIC_SETTING_KEYS.map((k) => [k, byKey.get(k) ?? ""]));
  }

  /** The registration form config as the storefront renders it (parsed + normalised, so a hand-edited bad value yields no custom fields rather than an error). */
  async getSignupConfig() {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: ["signup.form_schema", "signup.email_verify_required", "signup.phone_otp_required"] } }, select: { key: true, value: true } });
    const v = (k: string) => rows.find((r) => r.key === k)?.value ?? "";
    const parsed = parseSignupSchema(v("signup.form_schema"));
    return { schema: parsed.ok ? parsed.sections : [], emailVerifyRequired: v("signup.email_verify_required") === "true", phoneOtpRequired: v("signup.phone_otp_required") === "true" };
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
