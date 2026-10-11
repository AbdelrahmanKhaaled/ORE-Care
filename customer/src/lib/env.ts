import { z } from "zod";

import { parseApiUrl } from "@/lib/api-url";

// The CSP forbids eval; otherwise Zod probes `Function("")` on its first parse and logs a violation.
z.config({ jitless: true });

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().default("https://ore-care.nodeteam.site/api/v1"),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("ORÈ CARE"),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

// Each variable must be referenced literally so Next.js can inline it into the client bundle.
const apiUrl = parseApiUrl(process.env.NEXT_PUBLIC_API_URL, { required: process.env.NODE_ENV === "production" });
if (!apiUrl.ok) {
  throw new Error(`Invalid public environment configuration: ${apiUrl.error}`);
}

const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: apiUrl.value,
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME || undefined,
});

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  throw new Error(`Invalid public environment configuration: ${details}`);
}

export const publicEnv: PublicEnv = parsed.data;
