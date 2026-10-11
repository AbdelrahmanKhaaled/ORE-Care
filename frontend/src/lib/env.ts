import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z
    .url({ message: "NEXT_PUBLIC_API_URL must be a valid URL" })
    .default("https://ore-care.nodeteam.site/api/v1")
    .transform((value) => value.replace(/\/+$/, "")),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("ORÈ CARE"),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

// Each variable must be referenced literally so Next.js can inline it into the client bundle.
const apiUrl = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || undefined;

const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: apiUrl,
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME || undefined,
});

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  throw new Error(`Invalid public environment configuration: ${details}`);
}

export const publicEnv: PublicEnv = parsed.data;
