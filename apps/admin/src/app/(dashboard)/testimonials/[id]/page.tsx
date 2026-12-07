import type { Metadata } from "next";
import { TestimonialForm } from "@/components/testimonials/TestimonialForm";

export const metadata: Metadata = { title: "Edit testimonial" };
export default function Page({ params }: { params: { id: string } }) { return <TestimonialForm id={params.id} />; }
