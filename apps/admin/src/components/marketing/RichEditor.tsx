"use client";

import CharacterCount from "@tiptap/extension-character-count";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Code, Heading1, Heading2, Heading3, ImageIcon, Italic, Link as LinkIcon, List, ListOrdered, Minus, Table as TableIcon } from "lucide-react";
import { useEffect } from "react";
import { cn } from "@/lib/cn";

function Btn({ on, active, label, children }: { on: () => void; active?: boolean; label: string; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={!!active} onClick={on} className={cn("rounded p-1.5 hover:bg-zinc-100", active && "bg-primary/10 text-primary")}>{children}</button>;
}

function Toolbar({ ed }: { ed: Editor }) {
  const link = () => {
    const prev = ed.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link URL (leave empty to remove)", prev ?? "https://");
    if (url === null) return;
    if (!url.trim()) ed.chain().focus().extendMarkRange("link").unsetLink().run();
    else if (/^(https?:\/\/|mailto:|\/)/i.test(url.trim())) ed.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
    else window.alert("Links must start with http://, https://, mailto: or /");
  };
  const image = () => {
    const url = window.prompt("Image URL", "https://");
    if (url && /^https?:\/\//i.test(url.trim())) ed.chain().focus().setImage({ src: url.trim() }).run();
  };
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-zinc-200 p-1.5" role="toolbar" aria-label="Formatting">
      {([1, 2, 3] as const).map((l) => <Btn key={l} label={`Heading ${l}`} active={ed.isActive("heading", { level: l })} on={() => ed.chain().focus().toggleHeading({ level: l }).run()}>{l === 1 ? <Heading1 className="h-4 w-4" /> : l === 2 ? <Heading2 className="h-4 w-4" /> : <Heading3 className="h-4 w-4" />}</Btn>)}
      <span className="mx-1 h-5 w-px bg-zinc-200" />
      <Btn label="Bold" active={ed.isActive("bold")} on={() => ed.chain().focus().toggleBold().run()}><Bold className="h-4 w-4" /></Btn>
      <Btn label="Italic" active={ed.isActive("italic")} on={() => ed.chain().focus().toggleItalic().run()}><Italic className="h-4 w-4" /></Btn>
      <span className="mx-1 h-5 w-px bg-zinc-200" />
      <Btn label="Bullet list" active={ed.isActive("bulletList")} on={() => ed.chain().focus().toggleBulletList().run()}><List className="h-4 w-4" /></Btn>
      <Btn label="Ordered list" active={ed.isActive("orderedList")} on={() => ed.chain().focus().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Btn>
      <span className="mx-1 h-5 w-px bg-zinc-200" />
      <Btn label="Image" on={image}><ImageIcon className="h-4 w-4" /></Btn>
      <Btn label="Link" active={ed.isActive("link")} on={link}><LinkIcon className="h-4 w-4" /></Btn>
      <Btn label="Table" on={() => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon className="h-4 w-4" /></Btn>
      <Btn label="Horizontal rule" on={() => ed.chain().focus().setHorizontalRule().run()}><Minus className="h-4 w-4" /></Btn>
      <Btn label="Code block" active={ed.isActive("codeBlock")} on={() => ed.chain().focus().toggleCodeBlock().run()}><Code className="h-4 w-4" /></Btn>
    </div>
  );
}

export interface EditorValue { json: Record<string, unknown>; html: string }

/** TipTap editor. `initial` is only read once (and when `resetKey` changes). */
export function RichEditor({ initial, onChange, resetKey }: { initial?: Record<string, unknown> | null; onChange: (v: EditorValue) => void; resetKey?: string }) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false }),
      Link.configure({ openOnClick: false, autolink: false }), Image, Placeholder.configure({ placeholder: "Start writing your article…" }), CharacterCount,
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    ],
    content: (initial as object | undefined) ?? "",
    editorProps: { attributes: { class: "prose prose-zinc min-h-[420px] max-w-none p-4 focus:outline-none" } },
    onUpdate: ({ editor: e }) => onChange({ json: e.getJSON() as Record<string, unknown>, html: e.getHTML() }),
  });
  useEffect(() => { if (editor && initial) editor.commands.setContent(initial as object, { emitUpdate: false }); }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!editor) return <div className="h-[460px] animate-pulse rounded-xl bg-zinc-100" aria-busy="true" />;
  return (
    <div className="card overflow-hidden">
      <Toolbar ed={editor} />
      <EditorContent editor={editor} />
      <p className="border-t border-zinc-100 px-3 py-1.5 text-xs text-zinc-500">{editor.storage.characterCount.words()} words · {editor.storage.characterCount.characters()} characters</p>
    </div>
  );
}
