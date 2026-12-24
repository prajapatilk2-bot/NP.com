"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { type LinkTarget, type LinkTargetType } from "@nutropact/blocks";
import { Link as LinkIcon, Mail, Phone, MapPin, ShoppingCart, Folder, LayoutList, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { listPages } from "@/lib/api/cms";
import { listProducts } from "@/lib/api/products";
import { listCategories } from "@/lib/api/categories";
import type { CmsPage } from "@/types/api";
import type { Product } from "@/types/api";
import type { Category } from "@/types/api";

const TYPE_LABELS: Record<string, string> = {
  page: "Page",
  product: "Product",
  category: "Category",
  collection: "Collection (3c)",
  faq: "FAQ (3c)",
  url: "URL",
  phone: "Phone",
  email: "Email",
  whatsapp: "WhatsApp",
  anchor: "Anchor",
};

const TYPE_ICONS: Record<string, any> = {
  page: LinkIcon,
  product: ShoppingCart,
  category: Folder,
  collection: LayoutList,
  faq: HelpCircle,
  url: LinkIcon,
  phone: Phone,
  email: Mail,
  whatsapp: Phone,
  anchor: MapPin,
};

interface LinkPickerProps {
  value: LinkTarget | null;
  onChange: (v: LinkTarget | null) => void;
  disabled?: boolean;
}

export function LinkPicker({ value, onChange, disabled }: LinkPickerProps) {
  const [type, setType] = useState<LinkTargetType>(value?.type ?? "url");
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customUrl, setCustomUrl] = useState(value?.type === "url" ? (value as any).url : "");
  const [phone, setPhone] = useState(value?.type === "phone" ? (value as any).value : "");
  const [email, setEmail] = useState(value?.type === "email" ? value.value : "");
  const [whatsapp, setWhatsapp] = useState(value?.type === "whatsapp" ? value.value : "");
  const [anchor, setAnchor] = useState(value?.type === "anchor" ? value.anchor : "");
  const [newTab, setNewTab] = useState((value as any)?.newTab ?? false);

  useEffect(() => {
    if (type === "page" && pages.length === 0) {
      listPages({ limit: 100 }).then((r) => setPages(r.data?.data ?? []));
    }
    if (type === "product" && products.length === 0) {
      listProducts({ limit: 100 }).then((r) => setProducts(r.data?.data ?? []));
    }
    if (type === "category" && categories.length === 0) {
      listCategories().then((r) => setCategories(r.data ?? []));
    }
  }, [type, pages, products, categories]);

  const targetValue = useMemo((): LinkTarget | null => {
    if (!type) return null;
    switch (type) {
      case "page":
        return { type: "page", pageId: "" };
      case "product":
        return { type: "product", productId: "" };
      case "category":
        return { type: "category", categoryId: "" };
      case "collection":
        return { type: "collection", collectionId: "" };
      case "faq":
        return { type: "faq", faqId: "" };
      case "url":
        return { type: "url", url: customUrl.trim(), newTab };
      case "phone":
        return { type: "phone", value: phone.trim() };
      case "email":
        return { type: "email", value: email.trim() };
      case "whatsapp":
        return { type: "whatsapp", value: whatsapp.trim() };
      case "anchor":
        return { type: "anchor", anchor: anchor.trim() };
      default:
        return null;
    }
  }, [type, customUrl, phone, email, whatsapp, anchor, newTab]);

  const isValid = useMemo(() => {
    if (!targetValue) return false;
    switch (targetValue.type) {
      case "page":
        return !!targetValue.pageId;
      case "product":
        return !!targetValue.productId;
      case "category":
        return !!targetValue.categoryId;
      case "collection":
        return !!targetValue.collectionId;
      case "faq":
        return !!targetValue.faqId;
      case "url":
        return targetValue.url.trim().length > 0;
      case "phone":
      case "email":
      case "whatsapp":
        return targetValue.value.trim().length > 0;
      case "anchor":
        return targetValue.anchor.trim().length > 0;
      default:
        return false;
    }
  }, [targetValue]);

  const resolvePreview = useCallback((t: LinkTarget): string => {
    switch (t.type) {
      case "page": {
        const p = pages.find((x) => x.id === t.pageId);
        return p ? `/p/${p.slug}` : t.pageId;
      }
      case "product": {
        const p = products.find((x) => x.id === t.productId);
        return p ? `/products/${p.slug}` : t.productId;
      }
      case "category": {
        const c = categories.find((x) => x.id === t.categoryId);
        return c ? `/shop/${c.slug}` : t.categoryId;
      }
      case "url":
        return t.url;
      case "phone":
        return `tel:${t.value}`;
      case "email":
        return `mailto:${t.value}`;
      case "whatsapp":
        return `https://wa.me/${t.value}`;
      case "anchor":
        return `#${t.anchor}`;
      default:
        return "#";
    }
  }, [pages, products, categories]);

  return (
    <div className="space-y-2">
      <label className="text-xs font-semibold text-zinc-500 uppercase">Link target</label>
      <div className="flex gap-2">
        {Object.entries(TYPE_LABELS).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setType(type === key ? "url" : (key as LinkTargetType))}
            disabled={disabled}
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              type === key ? "bg-primary text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            <LinkIcon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <Modal open={open} onOpenChange={setOpen} title={`Add ${TYPE_LABELS[type] ?? type} link`}>
        <div className="space-y-4">
          {type === "page" && (
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-500">Page</label>
              <div className="max-h-60 overflow-y-auto space-y-1">
                {pages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setType("page");
                      setOpen(false);
                    }}
                    className="flex items-start gap-3 rounded-lg border border-zinc-200 p-3 text-left hover:border-primary hover:bg-primary/5"
                  >
                    <div className="flex-1">
                      <p className="font-medium text-zinc-800">{p.title}</p>
                      <p className="text-xs text-zinc-500">/p/{p.slug}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {type === "product" && (
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-500">Product</label>
              <div className="max-h-60 overflow-y-auto space-y-1">
                {products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setType("product");
                      setOpen(false);
                    }}
                    className="flex items-start gap-3 rounded-lg border border-zinc-200 p-3 text-left hover:border-primary hover:bg-primary/5"
                  >
                    <div className="flex-1">
                      <p className="font-medium text-zinc-800">{p.name}</p>
                      <p className="text-xs text-zinc-500">/products/{p.slug}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {type === "category" && (
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-500">Category</label>
              <div className="max-h-60 overflow-y-auto space-y-1">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setType("category");
                      setOpen(false);
                    }}
                    className="flex items-start gap-3 rounded-lg border border-zinc-200 p-3 text-left hover:border-primary hover:bg-primary/5"
                  >
                    <div className="flex-1">
                      <p className="font-medium text-zinc-800">{c.name}</p>
                      <p className="text-xs text-zinc-500">/shop/{c.slug}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {type === "url" && (
            <div className="space-y-2">
              <Input
                label="URL (https only, or relative path starting with /)"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://example.com or /products/slug"
              />
            </div>
          )}
          {type === "phone" && (
            <Input label="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" />
          )}
          {type === "email" && (
            <Input label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          )}
          {type === "whatsapp" && (
            <Input label="WhatsApp number" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+1 555 123 4567" />
          )}
          {type === "anchor" && (
            <Input label="Anchor (e.g. #faq)" value={anchor} onChange={(e) => setAnchor(e.target.value)} placeholder="#section-id" />
          )}
        </div>
        <div className="flex items-center gap-2">
          <Switch label="Open in new tab" checked={newTab} onCheckedChange={setNewTab} disabled={disabled} />
        </div>
        <div className="flex justify-end gap-3 mt-6">
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={disabled}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (targetValue && isValid) {
                onChange({ ...targetValue, newTab } as LinkTarget);
                setOpen(false);
              }
            }}
            disabled={disabled || !isValid}
          >
            Use link
          </Button>
        </div>
      </Modal>
    </div>
  );
}
