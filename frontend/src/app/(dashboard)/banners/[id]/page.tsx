import { BannerEditView } from "@/features/banners/components/banner-editor-views";

export default async function EditBannerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BannerEditView id={id} />;
}
