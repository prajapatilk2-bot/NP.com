"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/FormField";
import { Select } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { createMembershipPlan, updateMembershipPlan, getMembershipPlan } from "@/lib/api/memberships";
import { unwrap } from "@/lib/api/client";
import type { MembershipPlan, CreateMembershipPlanInput, UpdateMembershipPlanInput } from "@/types/api";

interface MembershipPlanEditorProps {
  isNew: boolean;
  planId?: string;
}

export function MembershipPlanEditor({ isNew, planId }: MembershipPlanEditorProps) {
  const { addToast } = useToast();
  const router = useRouter();
  const [plan, setPlan] = useState<MembershipPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form state
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [durationMonths, setDurationMonths] = useState("1");
  const [isActive, setIsActive] = useState(true);
  const [brandingColor, setBrandingColor] = useState("#FF6B00");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [benefits, setBenefits] = useState<any[]>([]);
  const [customBenefitDescriptions, setCustomBenefitDescriptions] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isNew && planId) {
      loadPlan(planId);
    }
  }, [isNew, planId]);

  async function loadPlan(id: string) {
    try {
      setLoading(true);
      const p = await unwrap(getMembershipPlan(id));
      setPlan(p);
      setSlug(p.slug);
      setName(p.name);
      setPrice(String(p.price));
      setDurationMonths(String(p.durationMonths));
      setIsActive(p.isActive);
      setBrandingColor(p.brandingColor ?? "#FF6B00");
      setWelcomeMessage(p.welcomeMessage ?? "");
      setBenefits(p.benefits ?? []);
      setCustomBenefitDescriptions(p.customBenefitDescriptions ?? {});
    } catch (e: any) {
      addToast(e.message || "Failed to load plan", "error");
      router.push("/memberships");
    } finally {
      setLoading(false);
    }
  }

  function addBenefit() {
    setBenefits([...benefits, { type: "", value: "", label: "" }]);
  }

  function removeBenefit(index: number) {
    setBenefits(benefits.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const benefitsValid = benefits.every((b) => b.type.trim());
      if (!benefitsValid) {
        addToast("All benefit types must be filled", "error");
        return;
      }

      const dto: CreateMembershipPlanInput | UpdateMembershipPlanInput = {
        slug,
        name,
        price,
        durationMonths: parseInt(durationMonths, 10) || 1,
        isActive,
        brandingColor,
        welcomeMessage: welcomeMessage || undefined,
        benefits: benefitsValid ? benefits : [],
        customBenefitDescriptions,
      };

      if (isNew) {
        await unwrap(createMembershipPlan(dto));
        addToast("Plan created", "success");
      } else {
        await unwrap(updateMembershipPlan(planId!, dto));
        addToast("Plan updated", "success");
      }
      router.push("/memberships");
    } catch (e: any) {
      addToast(e.message || "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-12 text-center">Loading…</div>;

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      <div className="flex items-center gap-2 mb-6">
        <button type="button" onClick={() => router.back()} className="flex items-center gap-1 text-sm text-zinc-500 hover:text-secondary"><ArrowLeft className="h-4 w-4" /> Back</button>
        <h1 className="font-display text-2xl font-extrabold text-secondary">{isNew ? "New Membership Plan" : "Edit Plan"}</h1>
      </div>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Input label="Slug*" value={slug} onChange={(e) => setSlug(e.target.value)} required placeholder="premium-annual" />
          </div>
          <div>
            <Input label="Name*" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Premium Annual" />
          </div>
          <div>
            <Input label="Price (₹)*" value={price} onChange={(e) => setPrice(e.target.value)} required type="number" step="0.01" min="0" placeholder="999" />
          </div>
          <div>
            <Input label="Duration (months)*" value={durationMonths} onChange={(e) => setDurationMonths(e.target.value)} required type="number" min="1" placeholder="12" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Input label="Branding Color" value={brandingColor} onChange={(e) => setBrandingColor(e.target.value)} type="color" />
          </div>
          <div className="flex items-end">
            <Switch label="Active" checked={isActive} onCheckedChange={setIsActive} />
          </div>
        </div>
        <div>
          <Textarea label="Welcome Message" value={welcomeMessage} onChange={(e) => setWelcomeMessage(e.target.value)} rows={3} placeholder="Welcome to NutroPact Premium! Enjoy exclusive benefits..." />
        </div>
        <div className="border border-zinc-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-zinc-700 mb-3">Benefits</h3>
          <p className="text-xs text-zinc-500 mb-3">Define what members get. Add custom benefit types beyond the built-in list.</p>
          {benefits.map((b, i) => (
            <div key={i} className="grid gap-3 md:grid-cols-4 items-end mb-3">
              <Input label={`Type ${i + 1}`} value={b.type} onChange={(e) => { const nb = [...benefits]; nb[i] = { ...nb[i], type: e.target.value }; setBenefits(nb); }} required placeholder="member_pricing" />
              <Input label="Value" value={b.value} onChange={(e) => { const nb = [...benefits]; nb[i] = { ...nb[i], value: e.target.value }; setBenefits(nb); }} placeholder="e.g. 10%" />
              <Input label="Label" value={b.label} onChange={(e) => { const nb = [...benefits]; nb[i] = { ...nb[i], label: e.target.value }; setBenefits(nb); }} placeholder="e.g. Free Shipping" />
              <button type="button" onClick={() => removeBenefit(i)} className="text-xs text-error">Remove</button>
            </div>
          ))}
          <button type="button" onClick={addBenefit} className="text-xs text-primary hover:bg-primary/5 rounded px-2 py-1">+ Add Benefit</button>
        </div>
        <div className="border border-zinc-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-zinc-700 mb-3">Custom Benefit Descriptions</h3>
          <p className="text-xs text-zinc-500 mb-3">Override labels for benefit types shown to members.</p>
          <div className="space-y-2">
            {Object.entries(customBenefitDescriptions).map(([key, value]) => (
              <div key={key} className="flex gap-2">
                <span className="w-24 text-xs text-zinc-500">{key}</span>
                <Input value={value} onChange={(e) => { setCustomBenefitDescriptions({ ...customBenefitDescriptions, [key]: e.target.value }); }} placeholder="Custom label" />
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-3 pt-6">
          <Button type="button" variant="outline" onClick={() => router.back()} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>{isNew ? "Create Plan" : "Save Plan"}</Button>
        </div>
      </form>
    </div>
  );
}
