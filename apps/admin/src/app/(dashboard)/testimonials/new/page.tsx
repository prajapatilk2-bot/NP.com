import type { Metadata } from "next";
import { TestimonialForm } from "@/components/testimonials/TestimonialForm";

export const metadata: Metadata = { title: "New testimonial" };
export default function Page() { return <TestimonialForm />; }
