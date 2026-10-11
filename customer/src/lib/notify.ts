import { toast } from "sonner";

import { errorMessage } from "@/types/api-error";

export function notifyError(error: unknown, fallback?: string) {
  toast.error(errorMessage(error, fallback));
}

export function notifySuccess(message: string, description?: string) {
  toast.success(message, description ? { description } : undefined);
}

export function notifyInfo(message: string, description?: string) {
  toast.info(message, description ? { description } : undefined);
}
