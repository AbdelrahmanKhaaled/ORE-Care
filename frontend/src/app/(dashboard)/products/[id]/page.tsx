import { ProductEditView } from "@/features/products/components/product-editor-views";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductEditView id={id} />;
}
