import { Injectable } from "@nestjs/common";
import { decryptValue, encryptValue, isEncrypted, loadKey, maskValue } from "./encryption";

/** Thin DI wrapper over ./encryption (the Prisma settings extension uses the functions directly). */
@Injectable()
export class EncryptionService {
  constructor() {
    loadKey(); // fail fast on a missing/invalid APP_ENCRYPTION_KEY
  }
  encrypt(plain: string): string { return encryptValue(plain); }
  decrypt(stored: string): string { return decryptValue(stored); }
  mask(stored: string | null | undefined): string { return maskValue(stored); }
  isEncrypted(v: unknown): boolean { return isEncrypted(v); }
}
