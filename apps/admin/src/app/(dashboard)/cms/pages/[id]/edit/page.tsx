import type { Metadata } from "next";
import { EditPage } from "@/components/cms/EditPage";

export const metadata: Metadata = { title: "Edit Page" };
export default function Page({ params }: { params: { id: string } }) { return <EditPage id={params.id} />; }
