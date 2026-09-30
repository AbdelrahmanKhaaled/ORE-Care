import { toast } from "sonner";

import { isApiError } from "@/types/api-error";

export function notifyError(error: unknown, fallback = "Something went wrong") {
  toast.error(isApiError(error) ? error.message : fallback);
}

export function notifySuccess(message: string) {
  toast.success(message);
}

export function notifyWarning(message: string) {
  toast.warning(message);
}
