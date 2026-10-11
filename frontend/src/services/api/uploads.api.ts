import { upload } from "./client";

export interface UploadedImage {
  url: string;
  path: string;
  mimeType: string;
  size: number;
}

export async function uploadImage(
  file: File,
  options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
): Promise<UploadedImage> {
  const body = new FormData();
  body.append("file", file);
  return upload<UploadedImage>("/admin/uploads/images", body, options);
}
