import { InventoryDetailView } from "@/features/inventory/components/inventory-detail-view";

export default async function InventoryVariantPage({ params }: { params: Promise<{ variantId: string }> }) {
  const { variantId } = await params;
  return <InventoryDetailView variantId={variantId} />;
}
