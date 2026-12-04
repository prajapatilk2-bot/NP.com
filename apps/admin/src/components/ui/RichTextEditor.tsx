"use client";

import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Heading3, Italic, List, ListOrdered } from "lucide-react";
import { useEffect } from "react";
import { cn } from "@/lib/cn";

/** Minimal Tiptap editor: bold, italic, headings, lists. Emits HTML (the storefront sanitises on render). */
export function RichTextEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] } })],
    content: value,
    immediatelyRender: false,
    editorProps: { attributes: { class: "min-h-[10rem] px-3 py-2 text-sm text-secondary focus:outline-none [&_h2]:text-lg [&_h2]:font-bold [&_h3]:font-semibold [&_ul]:ml-5 [&_ul]:list-disc [&_ol]:ml-5 [&_ol]:list-decimal [&_p]:my-1" } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? "" : e.getHTML()),
  });
  useEffect(() => { if (editor && value !== (editor.isEmpty ? "" : editor.getHTML())) editor.commands.setContent(value, { emitUpdate: false }); }, [value, editor]);
  if (!editor) return <div className="h-40 animate-pulse rounded-lg bg-zinc-100" />;

  const btn = (active: boolean, label: string, run: () => void, Icon: typeof Bold) => (
    <button type="button" aria-label={label} aria-pressed={active} onClick={run} className={cn("rounded p-1.5 hover:bg-zinc-100", active && "bg-zinc-200")}><Icon className="h-4 w-4" /></button>
  );
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-300 bg-white focus-within:ring-2 focus-within:ring-primary/30">
      <div className="flex gap-1 border-b border-zinc-200 bg-zinc-50 p-1">
        {btn(editor.isActive("bold"), "Bold", () => editor.chain().focus().toggleBold().run(), Bold)}
        {btn(editor.isActive("italic"), "Italic", () => editor.chain().focus().toggleItalic().run(), Italic)}
        {btn(editor.isActive("heading", { level: 2 }), "Heading 2", () => editor.chain().focus().toggleHeading({ level: 2 }).run(), Heading2)}
        {btn(editor.isActive("heading", { level: 3 }), "Heading 3", () => editor.chain().focus().toggleHeading({ level: 3 }).run(), Heading3)}
        {btn(editor.isActive("bulletList"), "Bullet list", () => editor.chain().focus().toggleBulletList().run(), List)}
        {btn(editor.isActive("orderedList"), "Numbered list", () => editor.chain().focus().toggleOrderedList().run(), ListOrdered)}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
