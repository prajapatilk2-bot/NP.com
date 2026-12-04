import { Loader2 } from "lucide-react";

export const Spinner = ({ className = "h-6 w-6" }: { className?: string }) => <Loader2 className={`animate-spin text-primary ${className}`} aria-label="Loading" />;
