import { handleSessionRoute } from "@/lib/session-route";

/** Finishes sign-up with `POST /auth/register/verify`; the account is created from the details sent with the code. */
export async function POST(request: Request) {
  return handleSessionRoute(request, {
    backendPath: "/auth/register/verify",
    fields: ["phone", "otpCode"],
    invalidMessage: "Phone number and verification code are required",
    successStatus: 201,
  });
}
