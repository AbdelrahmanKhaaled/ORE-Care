import type { Metadata } from "next";

import { HomeRoutine } from "@/features/home/components/home-routine";
import { HomeSteps } from "@/features/home/components/home-steps";
import { ProductView } from "@/features/product/components/product-view";
import { fetchProductMeta } from "@/lib/catalog-server";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await fetchProductMeta(slug);
  if (!product) return { title: "Product" };
  const cover = product.images.find((image) => image.isPrimary) ?? product.images[0];
  const description = product.shortDescription ?? `${product.name} by ${product.brand.name} at ORÈ CARE.`;
  return {
    title: `${product.name} · ${product.brand.name}`,
    description,
    openGraph: { title: product.name, description, images: cover ? [{ url: cover.url }] : undefined },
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
