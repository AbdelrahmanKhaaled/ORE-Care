import { isApiError } from "@/types/api-error";

/** Mirrors the backend: raster formats only (SVG can carry scripts), up to 5 MB. */
export const IMAGE_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
export const IMAGE_UPLOAD_ACCEPT = IMAGE_UPLOAD_TYPES.join(",");
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
export const IMAGE_UPLOAD_HINT = "JPG, PNG, WebP, GIF or AVIF, up to 5 MB.";

/** Returns why the file can't be uploaded, or null. The server re-checks the real format. */
export function imageFileError(file: File): string | null {
  if (!(IMAGE_UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    return `"${file.name}" isn't a supported image. Use a JPG, PNG, WebP, GIF or AVIF file.`;
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return `"${file.name}" is larger than 5 MB. Choose a smaller image.`;
  }
  return null;
}

/** Field error from the upload endpoint (e.g. unsupported format), else a generic message. */
export function uploadErrorMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.status === 0) return "Couldn't reach the server. Check your connection and try again.";
    if (error.status === 403) return "You don't have permission to upload images.";
    const fieldError = error.errors.find((issue) => issue.path === "file")?.message;
    if (fieldError) return fieldError;
  }
  return "The image couldn't be uploaded. Please try again.";
}
