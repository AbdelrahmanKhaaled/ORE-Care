import { BrandEditView } from "@/features/brands/components/brand-editor-views";

export default async function EditBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BrandEditView id={id} />;
}
