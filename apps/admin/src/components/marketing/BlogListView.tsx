"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { archiveBlog, importBlog, listBlog, previewNotion, type BlogRow } from "@/lib/api/marketing";
import { formatDate } from "@/lib/format";
import { useRouter } from "next/navigation";

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { addToast } = useToast();
  const [tab, setTab] = useState<"markdown" | "wordpress" | "notion">("markdown");
  const [md, setMd] = useState(""), [wp, setWp] = useState(""), [key, setKey] = useState(""), [page, setPage] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [preview, setPreview] = useState<{ title: string; excerpt: string } | null>(null);

  const run = async () => {
    setBusy(true); setError(null);
    const r = await importBlog(tab === "markdown" ? { source: "markdown", content: md } : tab === "wordpress" ? { source: "wordpress", url: wp.trim() } : { source: "notion", notionApiKey: key.trim(), notionPageId: page.trim() });
    setBusy(false);
    if (r.error) { setError(r.error.message); return; }
    addToast("Imported as a draft", "success");
    onDone(r.data.id);
  };
  const doPreview = async () => {
    setBusy(true); setError(null); setPreview(null);
    const r = await previewNotion(page.trim(), key.trim());
    setBusy(false);
    if (r.error) setError(r.error.message); else setPreview(r.data);
  };
  return (
    <Modal open onOpenChange={(o) => !o && !busy && onClose()} title="Import a post" description="Imports always create a draft — nothing is published automatically." className="max-w-2xl">
      <Tabs value={tab} onValueChange={(v) => { setTab(v as typeof tab); setError(null); }}>
        <TabsList><TabsTrigger value="markdown">Markdown</TabsTrigger><TabsTrigger value="wordpress">WordPress</TabsTrigger><TabsTrigger value="notion">Notion</TabsTrigger></TabsList>
        <TabsContent value="markdown"><Textarea label="Markdown" rows={10} value={md} onChange={(e) => setMd(e.target.value)} hint="The first # heading becomes the title." /></TabsContent>
        <TabsContent value="wordpress"><Input label="WordPress post URL" value={wp} placeholder="https://example.com/my-post" onChange={(e) => setWp(e.target.value)} hint="Uses the site's public REST API (/wp-json/wp/v2/posts)." /></TabsContent>
        <TabsContent value="notion">
          <div className="space-y-3">
            <Input label="Notion API key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} hint="Used for this import only — it is not stored." />
            <Input label="Notion page ID or URL" value={page} onChange={(e) => setPage(e.target.value)} hint="Share the page with your integration first." />
            <Button variant="outline" size="sm" disabled={!key || !page || busy} onClick={() => void doPreview()}>Preview</Button>
            {preview && <div className="rounded-lg bg-zinc-50 p-3 text-sm"><p className="font-semibold">{preview.title}</p><p className="text-zinc-600">{preview.excerpt}</p></div>}
          </div>
        </TabsContent>
      </Tabs>
      {error && <p role="alert" className="mt-3 rounded-lg bg-error/10 p-2 text-sm text-error">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button loading={busy} disabled={tab === "markdown" ? !md.trim() : tab === "wordpress" ? !wp.trim() : !key || !page} onClick={() => void run()}>Import as draft</Button>
      </div>
    </Modal>
  );
}

export function BlogListView() {
  const router = useRouter();
  const { addToast } = useToast();
  const t = usePaged("blog", (q) => listBlog({ page: q.page, limit: q.limit, search: q.search }), {});
  const [importing, setImporting] = useState(false);
  const [arch, setArch] = useState<BlogRow | null>(null);

  const cols: ColumnDef<BlogRow>[] = [
    { header: "Title", accessorKey: "title", cell: ({ row }) => <Link href={`/blog/${row.original.id}`} className="font-medium text-primary hover:underline">{row.original.title}</Link> },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "Published", accessorKey: "publishedAt", cell: ({ row }) => (row.original.publishedAt ? formatDate(row.original.publishedAt) : "—") },
    { header: "Views", accessorKey: "viewCount" },
    { header: "Tags", id: "tags", enableSorting: false, cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.tags.map((x) => <span key={x} className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600">{x}</span>)}</div> },
    {
      id: "actions", header: "Actions", enableSorting: false,
      cell: ({ row }) => (
        <div className="flex gap-1.5">
          <Button asChild size="sm" variant="outline"><Link href={`/blog/${row.original.id}`}>Edit</Link></Button>
          <RequireRole role={WRITE_ROLES}>{row.original.status !== "ARCHIVED" && <Button size="sm" variant="danger" onClick={() => setArch(row.original)}>Archive</Button>}</RequireRole>
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Blog" subtitle="Guides and articles — published posts appear on the storefront and in the sitemap."
        actions={<RequireRole role={WRITE_ROLES}><div className="flex gap-2"><Button variant="outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4" aria-hidden /> Import</Button><Button asChild><Link href="/blog/new"><Plus className="h-4 w-4" aria-hidden /> New Post</Link></Button></div></RequireRole>} />
      <DataTable columns={cols} data={t.rows} loading={t.loading} error={t.error} getRowId={(r) => r.id}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Search posts…" }}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        emptyTitle="No posts yet" emptyText="Write a post or import one from Markdown, WordPress or Notion." />
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={(id) => { setImporting(false); router.push(`/blog/${id}`); }} />}
      <ConfirmDialog open={!!arch} onOpenChange={(o) => !o && setArch(null)} title="Archive this post?" confirmLabel="Archive" destructive description="It disappears from the storefront. You can restore it by editing its status."
        onConfirm={async () => { if (arch) { const r = await archiveBlog(arch.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Post archived", "success"); await t.mutate(); } } setArch(null); }} />
    </div>
  );
}
