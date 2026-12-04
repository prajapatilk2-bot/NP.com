import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function NotFound() {
  return <EmptyState icon={SearchX} heading="Page not found" subtext="The page you're looking for doesn't exist." cta={{ label: "Back to home", href: "/" }} />;
}
