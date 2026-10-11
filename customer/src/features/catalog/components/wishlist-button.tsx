"use client";

import { Heart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { useToggleWishlist, useWishlistIds } from "@/features/catalog/hooks/use-wishlist";
import { cn } from "@/lib/utils";
import { loginPathFor } from "@/lib/safe-redirect";
import { useAuthStore } from "@/stores/auth.store";

interface WishlistButtonProps {
  productId: string;
  productName: string;
  /** `lg` is the larger heart on the product page gallery. */
  size?: "md" | "lg";
  className?: string;
  /** Called as the change starts (the heart is optimistic), e.g. to announce a removal. */
  onToggle?: (wasSaved: boolean) => void;
}

/** Heart from the app's Beauty Deals and Details screens. Guests are sent to sign in and brought back. */
export function WishlistButton({ productId, productName, size = "md", className, onToggle }: WishlistButtonProps) {
  const status = useAuthStore((state) => state.status);
  const { ids } = useWishlistIds();
  const toggle = useToggleWishlist();
  const router = useRouter();
  const pathname = usePathname();

  const authenticated = status === "authenticated";
  const saved = authenticated && ids.has(productId);

  return (
    <button
      type="button"
      aria-pressed={authenticated ? saved : undefined}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      aria-busy={toggle.isPending || undefined}
      aria-disabled={toggle.isPending || undefined}
      disabled={status === "unknown"}
      onClick={() => {
        if (toggle.isPending) return;
        if (!authenticated) {
          router.push(loginPathFor(pathname, window.location.search));
          return;
        }
        onToggle?.(saved);
        toggle.mutate({ productId, saved });
      }}
      className={cn(
        "relative z-10 flex items-center justify-center rounded-full border border-white/70 bg-white/85 text-brand-600 shadow-soft backdrop-blur-md transition-[transform,background-color,color] duration-200 hover:scale-105 hover:bg-white active:scale-95 disabled:opacity-60 aria-disabled:opacity-70",
        size === "lg" ? "size-12" : "size-9",
        className,
      )}
    >
      <Heart aria-hidden="true" className={cn("transition-colors", size === "lg" ? "size-5.5" : "size-4.5", saved && "fill-brand-600")} />
    </button>
  );
}
