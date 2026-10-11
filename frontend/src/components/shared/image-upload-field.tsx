"use client";

import * as React from "react";
import { Loader2Icon, Trash2Icon, UploadCloudIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IMAGE_UPLOAD_ACCEPT, IMAGE_UPLOAD_HINT, imageFileError, uploadErrorMessage } from "@/lib/image-upload";
import { uploadImage } from "@/services/api/uploads.api";
import { FormField } from "./form-fields";
import { ImagePreview } from "./image-url-field";

/** Runs one upload at a time, reporting progress; aborts when the component unmounts. */
export function useImageUploader(onBusyChange?: (busy: boolean) => void) {
  const [progress, setProgress] = React.useState<number | null>(null);
  const controllerRef = React.useRef<AbortController | null>(null);
  const busyRef = React.useRef(onBusyChange);

  React.useEffect(() => {
    busyRef.current = onBusyChange;
  }, [onBusyChange]);

  React.useEffect(() => () => controllerRef.current?.abort(), []);

  const upload = React.useCallback(async (file: File): Promise<string> => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setProgress(0);
    busyRef.current?.(true);
    try {
      const result = await uploadImage(file, { onProgress: setProgress, signal: controller.signal });
      return result.url;
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setProgress(null);
      busyRef.current?.(false);
    }
  }, []);

  return { upload, progress, isUploading: progress !== null };
}

export function UploadProgress({ progress, label = "Uploading" }: { progress: number; label?: string }) {
  return (
    <div className="flex w-full max-w-56 flex-col items-center gap-1.5" role="status" aria-live="polite">
      <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Loader2Icon className="size-3.5 animate-spin text-primary" aria-hidden="true" />
        {label}… {progress}%
      </span>
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
      </span>
    </div>
  );
}

/** Dashed drop target shared by single and multi-image pickers. */
export function ImageDropZone({
  inputId,
  multiple,
  disabled,
  onFiles,
  className,
  describedById,
  children,
}: {
  inputId: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  className?: string;
  describedById?: string;
  children: (openPicker: () => void) => React.ReactNode;
}) {
  const [dragging, setDragging] = React.useState(false);
  const openPicker = React.useCallback(() => {
    const input = document.getElementById(inputId);
    if (input instanceof HTMLInputElement) input.click();
  }, [inputId]);

  return (
    <div
      onDragOver={(event) => {
        if (disabled) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) onFiles(Array.from(event.dataTransfer.files));
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-5 text-center transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20",
        disabled && "opacity-60",
        className
      )}
    >
      {children(openPicker)}
      <input
        id={inputId}
        type="file"
        accept={IMAGE_UPLOAD_ACCEPT}
        multiple={multiple}
        disabled={disabled}
        tabIndex={-1}
        aria-describedby={describedById}
        className="sr-only"
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </div>
  );
}

export function ImageUploadField({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  onBusyChange,
  previewClassName = "size-24",
  fit,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  /** Stored image URL, or "" for none. */
  value: string;
  onChange: (url: string) => void;
  onBusyChange?: (busy: boolean) => void;
  previewClassName?: string;
  fit?: "cover" | "contain";
}) {
  const { upload, progress, isUploading } = useImageUploader(onBusyChange);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const shownError = uploadError ?? error;
  const messageId = shownError ? `${id}-error` : hint ? `${id}-hint` : undefined;

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    const problem = imageFileError(file);
    if (problem) {
      setUploadError(problem);
      return;
    }
    setUploadError(null);
    try {
      onChange(await upload(file));
    } catch (failure) {
      setUploadError(uploadErrorMessage(failure));
    }
  }

  return (
    <FormField id={id} label={label} hint={hint} error={shownError ?? undefined}>
      <div className="flex items-stretch gap-3">
        <ImagePreview src={value} alt={`${label} preview`} className={previewClassName} fit={fit} />
        <ImageDropZone
          inputId={id}
          disabled={isUploading}
          onFiles={handleFiles}
          describedById={messageId}
          className={cn("min-w-0 flex-1", shownError && "border-destructive/60")}
        >
          {(openPicker) =>
            isUploading ? (
              <UploadProgress progress={progress ?? 0} />
            ) : (
              <>
                <UploadCloudIcon className="size-5 text-primary" aria-hidden="true" />
                <p className="text-xs text-muted-foreground">
                  <button
                    type="button"
                    onClick={openPicker}
                    aria-describedby={messageId}
                    className="rounded font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {value ? `Replace ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
                  </button>{" "}
                  or drag it here
                </p>
                <p className="text-[11px] text-muted-foreground">{IMAGE_UPLOAD_HINT}</p>
                {value ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadError(null);
                      onChange("");
                    }}
                    className="mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2Icon className="size-3" aria-hidden="true" />
                    Remove {label.toLowerCase()}
                  </button>
                ) : null}
              </>
            )
          }
        </ImageDropZone>
      </div>
    </FormField>
  );
}
