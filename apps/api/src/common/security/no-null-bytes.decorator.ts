import { registerDecorator, ValidationOptions } from "class-validator";

/** Rejects strings containing NUL bytes (they truncate strings in C-backed libs and can bypass filters). */
export function NoNullBytes(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: "noNullBytes", target: object.constructor, propertyName, options: { message: `${propertyName} must not contain null bytes`, ...options },
      validator: { validate: (v: unknown) => typeof v !== "string" || !v.includes("\u0000") },
    });
}

/** Recursively checks arbitrary JSON (used by the global body guard for DTO-less / Record bodies). */
export function containsNullByte(v: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (typeof v === "string") return v.includes("\u0000");
  if (Array.isArray(v)) return v.some((x) => containsNullByte(x, depth + 1));
  if (v && typeof v === "object") return Object.entries(v as object).some(([k, x]) => k.includes("\u0000") || containsNullByte(x, depth + 1));
  return false;
}
