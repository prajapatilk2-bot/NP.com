import Image, { type ImageProps } from "next/image";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/cn";

/** next/image wrapper: renders a neutral placeholder when there is no image URL. */
export function SafeImage({ src, alt, className, ...props }: Omit<ImageProps, "src"> & { src?: string | null }) {
  if (!src) {
    return (
      <div className={cn("flex items-center justify-center bg-zinc-100 text-zinc-300", className)} role="img" aria-label={alt}>
        <ImageOff className="h-8 w-8" aria-hidden />
      </div>
    );
  }
  return <Image src={src} alt={alt} className={className} {...props} />;
}
