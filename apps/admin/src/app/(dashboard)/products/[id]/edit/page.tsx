import type { Metadata } from "next";
import { EditProduct } from "@/components/products/EditProduct";

export const metadata: Metadata = { title: "Edit Product" };
export default function Page({ params }: { params: { id: string } }) { return <EditProduct id={params.id} />; }
