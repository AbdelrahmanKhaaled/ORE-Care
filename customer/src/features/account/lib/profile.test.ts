import { describe, expect, it } from "vitest";

import { profileChanges, profileFormValues, profileSaveErrors, profileSchema } from "@/features/account/lib/profile";
import { customerProfile } from "@/test/account-fixtures";
import { ApiError } from "@/types/api-error";

describe("profileSchema", () => {
  const valid = { fullName: "Nour Hassan", email: "", gender: "", dateOfBirth: "" } as const;

  it("accepts optional fields left empty and turns them into null", () => {
    expect(profileSchema.parse(valid)).toEqual({ fullName: "Nour Hassan", email: null, gender: null, dateOfBirth: null });
  });

  it("trims values and keeps a valid email, gender and date of birth", () => {
    expect(
      profileSchema.parse({ fullName: "  Nour  ", email: " Nour@Example.com ", gender: "FEMALE", dateOfBirth: "1995-04-12" }),
    ).toEqual({ fullName: "Nour", email: "Nour@Example.com", gender: "FEMALE", dateOfBirth: "1995-04-12" });
  });

  it("rejects a short name, a malformed email and a future birth date", () => {
    const result = profileSchema.safeParse({ ...valid, fullName: "N", email: "nour@", dateOfBirth: "2999-01-01" });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["fullName", "email", "dateOfBirth"]));
    expect(result.error?.issues.find((issue) => issue.path[0] === "email")?.message).toBe(
      "Enter a valid email address, e.g. name@example.com",
    );
  });

  it("caps email at the backend's 191 characters", () => {
    const email = `${"a".repeat(185)}@ex.com`;
    expect(profileSchema.safeParse({ ...valid, email }).success).toBe(false);
  });
});

describe("profileChanges", () => {
  it("sends only the fields that changed", () => {
    const profile = customerProfile({ email: "nour@example.com", gender: "FEMALE" });
    const parsed = profileSchema.parse({ ...profileFormValues(profile), fullName: "Nour H." });
    expect(profileChanges(profile, parsed)).toEqual({ fullName: "Nour H." });
  });

  it("is empty when nothing changed and clears a removed email with null", () => {
    const profile = customerProfile({ email: "nour@example.com" });
    expect(profileChanges(profile, profileSchema.parse(profileFormValues(profile)))).toEqual({});
    const cleared = profileSchema.parse({ ...profileFormValues(profile), email: "" });
    expect(profileChanges(profile, cleared)).toEqual({ email: null });
  });
});

describe("profileSaveErrors", () => {
  it("puts a taken email (409) under the email field", () => {
    const result = profileSaveErrors(new ApiError("Email already in use", 409, "CONFLICT"));
    expect(result.fields).toEqual({ email: "This email is already used by another account." });
  });

  it("maps backend validation errors to their fields", () => {
    const error = new ApiError("Validation failed", 422, "VALIDATION_ERROR", [
      { path: "body.fullName", message: "Full name is too long" },
      { path: "body.avatarUrl", message: "Ignored" },
    ]);
    expect(profileSaveErrors(error)).toEqual({ fields: { fullName: "Full name is too long" }, message: "Full name is too long" });
  });

  it("has friendly messages for network and unknown failures", () => {
    expect(profileSaveErrors(new ApiError("offline", 0)).message).toBe("We couldn't reach ORÈ CARE. Check your connection and try again.");
    expect(profileSaveErrors(new Error("boom")).message).toContain("couldn't save your details");
  });
});
