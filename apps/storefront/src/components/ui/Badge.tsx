import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const badgeVariants = cva("inline-flex items-center", {
  variants: {
    variant: {
      sale: "badge-sale",
      new: "rounded bg-accent px-2 py-0.5 text-xs font-bold text-secondary",
      featured: "rounded bg-secondary px-2 py-0.5 text-xs font-bold text-white",
      "out-of-stock": "rounded bg-zinc-200 px-2 py-0.5 text-xs font-bold text-zinc-600",
      neutral: "rounded bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-700",
    },
  },
  defaultVariants: { variant: "neutral" },
});

export function Badge({ className, variant, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
