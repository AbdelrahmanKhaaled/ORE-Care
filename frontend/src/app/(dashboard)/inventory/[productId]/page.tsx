import { InventoryDetailView } from "@/features/inventory/components/inventory-detail-view";

export default async function InventoryProductPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <InventoryDetailView productId={productId} />;
}
