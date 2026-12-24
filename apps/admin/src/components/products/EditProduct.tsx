"use client";

import useSWR from "swr";
import { ProductForm } from "./ProductForm";
import { Skeleton } from "@/components/ui/Skeleton";
import { PageHeader } from "@/components/ui/PageHeader";
import { unwrap } from "@/lib/api/client";
import { getProduct } from "@/lib/api/products";
import { WhereUsedPanel } from "@/components/cms/WhereUsedPanel";

export function EditProduct({ id }: { id: string }) {
  const { data, error, isLoading } = useSWR(["product", id], () => unwrap(getProduct(id)), { revalidateOnFocus: false });
  return (
    <>
      <PageHeader title={data ? `Edit: ${data.name}` : "Edit product"} />
      {isLoading ? <Skeleton className="h-96 w-full" /> : error || !data ? <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Product not found"}</p> : (
        <>
          <WhereUsedPanel targetType="product" targetId={id} label="product" />
          <ProductForm product={data} />
        </>
      )}
    </>
  );
}
