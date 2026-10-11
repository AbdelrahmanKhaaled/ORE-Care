export interface UploadsOptions {
  /** Folder that holds uploaded files; served read-only under `/uploads`. */
  directory: string;
  /** Public origin of the API (e.g. https://api.orecare.com). Defaults to the request's origin. */
  publicBaseUrl?: string;
}

export interface UploadedImage {
  /** Absolute URL to store in `imageUrl`, `logoUrl`, `bannerUrl` or product `images[].url`. */
  url: string;
  path: string;
  mimeType: string;
  size: number;
}
