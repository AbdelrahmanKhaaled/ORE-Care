import { CategoryEditView } from "@/features/categories/components/category-editor-views";

export default async function EditCategoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CategoryEditView id={id} />;
}
