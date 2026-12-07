import type { Metadata } from "next";
import { BogoForm } from "@/components/promotions/forms";

export const metadata: Metadata = { title: "New bogo offer" };
export default function Page() { return <BogoForm />; }
