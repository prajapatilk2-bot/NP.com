import { Prisma } from "@nutropact/database";
import { decryptValue, encryptValue, isEncrypted } from "../crypto/encryption";
import { auditSink } from "./security-audit.hook";
import { isSensitiveKey } from "./sensitive-keys";

const lastRead = new Map<string, number>();
/** SETTING_READ is emitted once per key per minute so config caches don't flood the log. */
function auditRead(key: string) {
  const now = Date.now();
  if ((lastRead.get(key) ?? 0) > now - 60_000) return;
  lastRead.set(key, now);
  auditSink("SETTING_READ", { actor: "system", actorType: "system", key });
}

function encData(data: any, key?: string, quiet = false) {
  if (!data || typeof data !== "object") return;
  const k = data.key ?? key;
  const v = data.value;
  if (typeof k === "string" && isSensitiveKey(k) && typeof v === "string" && v !== "" && !isEncrypted(v)) {
    data.value = encryptValue(v);
    if (!quiet) auditSink("SETTING_WRITE", { actor: "system", key: k });
  }
}

function decRow(row: any): any {
  if (row && typeof row === "object" && typeof row.value === "string" && isEncrypted(row.value)) {
    try {
      if (typeof row.key === "string") auditRead(row.key);
      return { ...row, value: decryptValue(row.value) };
    } catch {
      return { ...row, value: "" }; // tampered / wrong key: treat as unset rather than leaking ciphertext
    }
  }
  return row;
}

/**
 * Transparent at-rest encryption for sensitive Settings rows: encrypts on write, decrypts in memory on read.
 * Decrypted values never reach HTTP — controllers return masks (see SettingsService.getAll).
 */
export const settingsCryptoExtension = Prisma.defineExtension({
  name: "settings-crypto",
  query: {
    settings: {
      async $allOperations({ operation, args, query }: { operation: string; args: any; query: (a: any) => Promise<any> }) {
        const a = args ?? {};
        switch (operation) {
          case "create": encData(a.data); break;
          case "update": encData(a.data, a.where?.key); break;
          case "updateMany": encData(a.data, typeof a.where?.key === "string" ? a.where.key : undefined); break;
          case "upsert": encData(a.create, undefined, true); encData(a.update, a.where?.key); break;
          case "createMany": (Array.isArray(a.data) ? a.data : [a.data]).forEach((d: any) => encData(d)); break;
          default: break;
        }
        const res = await query(a);
        if (Array.isArray(res)) return res.map(decRow);
        return decRow(res);
      },
    },
  },
});
