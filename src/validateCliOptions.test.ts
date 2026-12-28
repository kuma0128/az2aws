import { describe, expect, it } from "vitest";
import { validateCliOptions } from "./validateCliOptions";

describe("validateCliOptions", () => {
  it("allows listing roles for one profile", () => {
    expect(() => validateCliOptions({ listRoles: true })).not.toThrow();
  });

  it.each([
    ["allProfiles", "--all-profiles"],
    ["configure", "--configure"],
    ["credentialProcess", "--credential-process"],
    ["forceRefresh", "--force-refresh"],
  ])("rejects --list-roles with %s", (key, flag) => {
    expect(() => validateCliOptions({ listRoles: true, [key]: true })).toThrow(
      `--list-roles cannot be used with ${flag}.`,
    );
  });

  it("allows credential-process on its own", () => {
    expect(() => validateCliOptions({ credentialProcess: true })).not.toThrow();
  });

  it("rejects using credential-process with all-profiles", () => {
    expect(() =>
      validateCliOptions({
        allProfiles: true,
        credentialProcess: true,
      }),
    ).toThrow("--credential-process cannot be used with --all-profiles.");
  });

  it("rejects using credential-process with configure", () => {
    expect(() =>
      validateCliOptions({
        configure: true,
        credentialProcess: true,
      }),
    ).toThrow("--credential-process cannot be used with --configure.");
  });
});
