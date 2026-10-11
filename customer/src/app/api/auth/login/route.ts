import { handleSessionRoute } from "@/lib/session-route";

/** Phone + password sign-in with `POST /auth/login`. */
export async function POST(request: Request) {
  return handleSessionRoute(request, {
    backendPath: "/auth/login",
    fields: ["phone", "password"],
    invalidMessage: "Phone number and password are required",
  });
}
