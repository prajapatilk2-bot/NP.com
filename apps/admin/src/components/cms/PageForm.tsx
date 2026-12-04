"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { createPage, updatePage } from "@/lib/api/cms";
import { slugify } from "@/lib/format";
import type { CmsPage } from "@/types/api";

const parseSections = (s: string): { ok: true; value: Record<string, unknown>[] } | { ok: false; message: string } => {
  try {
    const v = JSON.parse(s || "[]");
    if (!Array.isArray(v) || v.some((x) => typeof x !== "object" || x === null || Array.isArray(x))) return { ok: false, message: "Sections must be a JSON array of objects" };
    return { ok: true, value: v };
  } catch (e) { return { ok: false, message: `Invalid JSON: ${(e as Error).message}` }; }
};

const schema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and hyphens only"),
  metaTitle: z.string().max(200), metaDescription: z.string().max(400), isPublished: z.boolean(),
  sections: z.string().superRefine((s, ctx) => { const p = parseSections(s); if (!p.ok) ctx.addIssue({ code: "custom", message: p.message }); }),
});
type Values = z.infer<typeof schema>;

// TODO(Phase 2): replace the JSON textarea with a visual section builder.
export function PageForm({ page }: { page?: CmsPage }) {
  const router = useRouter();
  const { addToast } = useToast();
  const { register, control, watch, setValue, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { title: page?.title ?? "", slug: page?.slug ?? "", metaTitle: page?.metaTitle ?? "", metaDescription: page?.metaDescription ?? "", isPublished: page?.isPublished ?? false, sections: JSON.stringify(page?.sections ?? [], null, 2) },
  });
  const raw = watch("sections");
  const parsed = parseSections(raw);

  const onSubmit = async (v: Values) => {
    const sections = (parseSections(v.sections) as { value: Record<string, unknown>[] }).value;
    const body = { title: v.title, slug: v.slug, metaTitle: v.metaTitle || undefined, metaDescription: v.metaDescription || undefined, isPublished: v.isPublished, sections };
    const r = page ? await updatePage(page.id, body) : await createPage(body);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Page saved", "success");
    router.push("/cms/pages");
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="card max-w-3xl space-y-4 p-5">
      <Input label="Title" error={errors.title?.message} {...register("title", { onChange: (e) => { if (!page) setValue("slug", slugify(e.target.value)); } })} />
      <Input label="Slug" error={errors.slug?.message} {...register("slug")} />
      <Input label="Meta title" {...register("metaTitle")} />
      <Textarea label="Meta description" rows={2} {...register("metaDescription")} />
      <Controller control={control} name="isPublished" render={({ field }) => <Switch label="Published" checked={field.value} onCheckedChange={field.onChange} />} />
      <Textarea label="Sections (JSON array)" rows={10} className="font-mono text-xs" error={errors.sections?.message} {...register("sections")} />
      <div><p className="mb-1 text-sm font-medium text-zinc-700">Preview</p>
        <pre className="max-h-64 overflow-auto rounded-lg bg-secondary p-3 text-xs text-zinc-100">{parsed.ok ? JSON.stringify(parsed.value, null, 2) : parsed.message}</pre></div>
      <RequireRole role={WRITE_ROLES}><div className="flex gap-3"><Button type="submit" loading={isSubmitting}>{page ? "Save changes" : "Create page"}</Button><Button variant="outline" disabled={isSubmitting} onClick={() => router.push("/cms/pages")}>Cancel</Button></div></RequireRole>
    </form>
  );
}
