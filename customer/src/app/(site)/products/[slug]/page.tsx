import type { Metadata } from "next";

import { displayName } from "@/features/catalog/lib/localized-text";
import { HomeRoutine } from "@/features/home/components/home-routine";
import { HomeSteps } from "@/features/home/components/home-steps";
import { ProductView } from "@/features/product/components/product-view";
import { fetchProductMeta } from "@/lib/catalog-server";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await fetchProductMeta(slug);
  if (!product) return { title: "Product" };
  const cover = product.images.find((image) => image.isPrimary) ?? product.images[0];
  const name = displayName(product);
  const brand = product.brand?.name;
  const description = product.shortDescription ?? (brand ? `${name} by ${brand} at ORÈ CARE.` : `${name} at ORÈ CARE.`);
  return {
    title: brand ? `${name} · ${brand}` : name,
    description,
    openGraph: { title: name, description, images: cover ? [{ url: cover.url }] : undefined },
  };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  return (
    <>
      <ProductView key={slug} slug={slug} />
      <HomeSteps />
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeRoutine />
      </div>
    </>
  );
}
