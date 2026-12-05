"use client";

import * as Accordion from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import type { FaqItem } from "@/lib/structured-data";

/** Visible FAQ — rendered from exactly the same items as the FAQPage JSON-LD so the two never drift apart. */
export function FaqAccordion({ items, title = "Frequently Asked Questions" }: { items: FaqItem[]; title?: string }) {
  if (items.length === 0) return null;
  return (
    <section className="mt-12 max-w-3xl" aria-labelledby="faq-h" data-testid="faq-section">
      <h2 id="faq-h" className="font-display text-xl font-bold text-secondary">{title}</h2>
      <Accordion.Root type="single" collapsible className="mt-3 divide-y divide-zinc-200 rounded-lg border border-zinc-200">
        {items.map((f, i) => (
          <Accordion.Item key={i} value={`faq-${i}`}>
            <Accordion.Header>
              <Accordion.Trigger className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-secondary hover:text-primary">
                {f.question}
                <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content className="px-4 pb-4 text-sm text-zinc-700"><p className="whitespace-pre-line">{f.answer}</p></Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </section>
  );
}
