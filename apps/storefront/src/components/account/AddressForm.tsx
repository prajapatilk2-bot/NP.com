"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { AddressInput } from "@/types/api";

export const addressSchema = z.object({
  firstName: z.string().trim().min(1, "Required"),
  lastName: z.string().trim().min(1, "Required"),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  addressLine1: z.string().trim().min(3, "Required"),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(1, "Required"),
  state: z.string().trim().min(1, "Required"),
  pincode: z.string().trim().regex(/^\d{6}$/, "Enter a 6-digit pincode"),
});
export type AddressValues = z.infer<typeof addressSchema>;

interface Props {
  defaultValues?: Partial<AddressValues>;
  submitLabel: string;
  onSubmit: (v: AddressInput) => Promise<void> | void;
  onCancel?: () => void;
  error?: string | null;
}

export function AddressForm({ defaultValues, submitLabel, onSubmit, onCancel, error }: Props) {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<AddressValues>({ resolver: zodResolver(addressSchema), defaultValues });
  const f = (name: keyof AddressValues, label: string, extra: Record<string, unknown> = {}) => (
    <Input label={label} error={errors[name]?.message} disabled={isSubmitting} {...extra} {...register(name)} />
  );
  return (
    <form onSubmit={handleSubmit((v) => onSubmit({ ...v, addressLine2: v.addressLine2 || undefined, country: "IN" }))} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {f("firstName", "First name", { autoComplete: "given-name" })}
        {f("lastName", "Last name", { autoComplete: "family-name" })}
      </div>
      {f("phone", "Mobile number", { type: "tel", inputMode: "numeric", maxLength: 10, autoComplete: "tel-national" })}
      {f("addressLine1", "Address line 1", { autoComplete: "address-line1" })}
      {f("addressLine2", "Address line 2 (optional)", { autoComplete: "address-line2" })}
      <div className="grid gap-4 sm:grid-cols-3">
        {f("city", "City", { autoComplete: "address-level2" })}
        {f("state", "State", { autoComplete: "address-level1" })}
        {f("pincode", "Pincode", { inputMode: "numeric", maxLength: 6, autoComplete: "postal-code" })}
      </div>
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex gap-3">
        <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>}
      </div>
    </form>
  );
}
