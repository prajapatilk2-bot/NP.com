/** Bridge so the (non-DI) Prisma settings extension can emit audit events once SecurityAuditService exists. */
import type { AuditOptions } from "./security-audit.service";
type Sink = (event: string, opts?: AuditOptions) => void;
let sink: Sink | null = null;
export const setAuditSink = (s: Sink) => { sink = s; };
export const auditSink: Sink = (event, opts) => { try { sink?.(event, opts); } catch { /* never throws */ } };
