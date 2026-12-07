"use client";

import { ExternalLink, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { createBlog, getBlog, updateBlog, type BlogPost, type BlogStatus, type FaqItem } from "@/lib/api/marketing";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import { FileUpload } from "@/components/ui/FileUpload";
import { RichEditor, type EditorValue } from "./RichEditor";

const STOREFRONT = (process.env.NEXT_PUBLIC_STOREFRONT_URL || "http://localhost:3000").replace(/\/$/, "");
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 90).replace(/^-|-$/g, "");
const words = (html: string) => html.replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length;

export function BlogEditor({ id }: { id?: string }) {
  const q = useSWR(id ? ["blog", id] : null, () => unwrap(getBlog(id as string)), { revalidateOnFocus: false });
  if (id && q.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-[480px] w-full" /></div>;
  if (id && q.error) return <p role="alert" className="text-error">{(q.error as Error).message}</p>;
  return <Inner id={id} post={q.data} />;
}

function Inner({ id: initialId, post }: { id?: string; post?: BlogPost }) {
  const router = useRouter();
  const { addToast } = useToast();
  const [id, setId] = useState(initialId);
  const [title, setTitle] = useState(post?.title ?? ""), [slug, setSlug] = useState(post?.slug ?? ""), [slugTouched, setSlugTouched] = useState(!!post);
  const [excerpt, setExcerpt] = useState(post?.excerpt ?? ""), [cover, setCover] = useState(post?.coverImage ?? "");
  const [author, setAuthor] = useState(post?.authorName ?? ""), [avatar, setAvatar] = useState(post?.authorAvatarUrl ?? "");
  const [tags, setTags] = useState<string[]>(post?.tags ?? []), [tagInput, setTagInput] = useState("");
  const [metaTitle, setMetaTitle] = useState(post?.metaTitle ?? ""), [metaDesc, setMetaDesc] = useState(post?.metaDescription ?? "");
  const [faq, setFaq] = useState<FaqItem[]>(post?.faqItems ?? []);
  const [status, setStatus] = useState<BlogStatus>(post?.status ?? "DRAFT"), [publishedAt, setPublishedAt] = useState(toLocalInput(post?.publishedAt));
  const body = useRef<EditorValue | null>(post ? { json: post.content, html: post.contentHtml ?? "" } : null);
  const [wordCount, setWordCount] = useState(words(post?.contentHtml ?? ""));
  const [saving, setSaving] = useState<"save" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!slugTouched) setSlug(slugify(title)); }, [title, slugTouched]);
  const readTime = Math.max(1, Math.ceil(wordCount / 200));

  const save = async (publish: boolean) => {
    if (!title.trim()) { setError("Title is required"); return; }
    setError(null); setSaving(publish ? "publish" : "save");
    const nextStatus: BlogStatus = publish ? "PUBLISHED" : status;
    const payload = {
      title: title.trim(), slug: slug.trim() || undefined, excerpt: excerpt.trim(), coverImage: cover.trim(), authorName: author.trim(), authorAvatarUrl: avatar.trim(), tags,
      metaTitle: metaTitle.trim(), metaDescription: metaDesc.trim(), faqItems: faq.filter((f) => f.question.trim() && f.answer.trim()), status: nextStatus,
      publishedAt: publishedAt ? fromLocalInput(publishedAt) : undefined,
      ...(body.current ? { content: body.current.json, contentHtml: body.current.html } : {}),
    };
    const r = id ? await updateBlog(id, payload) : await createBlog(payload);
    setSaving(null);
    if (r.error) { setError(r.error.message); addToast(r.error.message, "error"); return; }
    setStatus(r.data.status); setSlug(r.data.slug); setPublishedAt(toLocalInput(r.data.publishedAt));
    addToast(publish ? "Post published" : "Post saved", "success");
    if (!id) { setId(r.data.id); router.replace(`/blog/${r.data.id}`); }
  };
  const addTag = () => { const t = tagInput.trim().toLowerCase(); if (t && !tags.includes(t) && tags.length < 20) setTags([...tags, t]); setTagInput(""); };

  return (
    <div className="space-y-4">
      <PageHeader title={id ? "Edit post" : "New post"}
        actions={<div className="flex flex-wrap gap-2">
          {id && <Button asChild variant="outline"><a href={`${STOREFRONT}/blog/${slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" aria-hidden /> Preview</a></Button>}
          <Button variant="outline" loading={saving === "save"} disabled={!!saving} onClick={() => void save(false)}>Save</Button>
          <Button loading={saving === "publish"} disabled={!!saving} onClick={() => void save(true)}>{status === "PUBLISHED" ? "Update & publish" : "Publish"}</Button>
        </div>} />
      {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[7fr_3fr]">
        <div className="space-y-3">
          <Input label="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <RichEditor initial={post?.content} resetKey={post?.id} onChange={(v) => { body.current = v; setWordCount(words(v.html)); }} />
        </div>
        <aside className="space-y-3">
          <div className="card space-y-3 p-4">
            <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as BlogStatus)}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></Select>
            <Input label="Published at" type="datetime-local" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} hint="Defaults to now when published." />
            <Input label="Slug" value={slug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value); }} hint={`/blog/${slug || "…"}`} />
            <Textarea label={`Excerpt (${excerpt.length}/300)`} value={excerpt} maxLength={300} rows={3} onChange={(e) => setExcerpt(e.target.value)} />
            <FileUpload folder="blog" label="Cover image" value={cover} onChange={setCover} />
            <Input label="Author name" value={author} onChange={(e) => setAuthor(e.target.value)} />
            <FileUpload folder="avatars" label="Author avatar" value={avatar} onChange={setAvatar} />
            <div>
              <Input label="Tags" value={tagInput} placeholder="Type a tag, press Enter" onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } }} />
              <div className="mt-1.5 flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs">{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))}><X className="h-3 w-3" /></button></span>)}</div>
            </div>
            <p className="text-xs text-zinc-500">Estimated read time: {readTime} min ({wordCount} words)</p>
          </div>
          <div className="card space-y-3 p-4">
            <h2 className="font-display text-sm font-bold">SEO</h2>
            <Input label={`Meta title (${metaTitle.length}/60)`} value={metaTitle} maxLength={120} onChange={(e) => setMetaTitle(e.target.value)} />
            <Textarea label={`Meta description (${metaDesc.length}/160)`} value={metaDesc} maxLength={320} rows={3} onChange={(e) => setMetaDesc(e.target.value)} />
          </div>
          <div className="card space-y-3 p-4">
            <div className="flex items-center justify-between"><h2 className="font-display text-sm font-bold">FAQ</h2><Button size="sm" variant="outline" onClick={() => setFaq([...faq, { question: "", answer: "" }])}>Add</Button></div>
            {faq.length === 0 && <p className="text-xs text-zinc-500">Optional. Adds FAQ structured data to the post.</p>}
            {faq.map((f, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-zinc-200 p-2">
                <Input aria-label="Question" placeholder="Question" value={f.question} onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))} />
                <Textarea aria-label="Answer" placeholder="Answer" rows={2} value={f.answer} onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} />
                <button type="button" className="text-xs text-error" onClick={() => setFaq(faq.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
