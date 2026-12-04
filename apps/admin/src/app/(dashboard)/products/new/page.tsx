import type { Metadata } from "next";
import { ProductForm } from "@/components/products/ProductForm";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "New Product" };
export default function Page() { return <><PageHeader title="Add product" /><ProductForm /></>; }
