import { handleSessionRoute } from "@/lib/session-route";

/** Sets a new password with the WhatsApp code (`POST /auth/password/reset`) and signs in. */
export async function POST(request: Request) {
  return handleSessionRoute(request, {
    backendPath: "/auth/password/reset",
    fields: ["phone", "otpCode", "password"],
    invalidMessage: "Phone number, verification code and new password are required",
  });
}
