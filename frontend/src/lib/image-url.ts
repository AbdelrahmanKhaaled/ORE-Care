import { z } from "zod";

const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"];

/**
 * Accepts any http(s) URL; when the path ends in a file extension it must be an image format.
 * CDN URLs without an extension are allowed because the backend only checks the protocol.
 */
export function isValidImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const lastSegment = url.pathname.split("/").pop() ?? "";
  const dot = lastSegment.lastIndexOf(".");
  if (dot === -1) return true;
  return IMAGE_EXTENSIONS.includes(lastSegment.slice(dot + 1).toLowerCase());
}

export const IMAGE_URL_MESSAGE = "Use an http(s) link to a JPG, PNG, WebP, GIF, AVIF or SVG image";

export const imageUrlSchema = z
  .string()
  .trim()
  .min(1, "Image URL is required")
  .max(500, "Image URL cannot exceed 500 characters")
  .refine(isValidImageUrl, IMAGE_URL_MESSAGE);

/** Same rules as `imageUrlSchema`, but an empty string means "no image". */
export const optionalImageUrlSchema = z
  .string()
  .trim()
  .max(500, "Image URL cannot exceed 500 characters")
  .refine((value) => value === "" || isValidImageUrl(value), IMAGE_URL_MESSAGE);
