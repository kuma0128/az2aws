import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { login } from "./login";
import { configureProfileAsync } from "./configureProfileAsync";

vi.mock("./login", () => ({
  login: {
    loginAsync: vi.fn().mockResolvedValue(undefined),
    loginAll: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("./configureProfileAsync", () => ({
  configureProfileAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./updateNotifier", () => ({
  checkForUpdate: vi.fn().mockResolvedValue(undefined),
}));

describe("CLI prompt options", () => {
  const originalArgv = process.argv;

  function mockTerminal(input: boolean, output: boolean): void {
    vi.spyOn(process, "stdin", "get").mockReturnValue(
      Object.create(process.stdin, { isTTY: { value: input } }),
    );
    vi.spyOn(process, "stdout", "get").mockReturnValue(
      Object.create(process.stdout, { isTTY: { value: output } }),
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.spyOn(process, "on").mockReturnValue(process);
    mockTerminal(true, true);
  });

  afterEach(() => {
    process.argv = originalArgv;
    vi.restoreAllMocks();
  });

  it.each([
    { flags: [], mode: "auto" },
    { flags: ["--no-prompt"], mode: "no-prompt" },
    { flags: ["--prompt"], mode: "prompt" },
    { flags: ["--no-prompt", "--prompt"], mode: "prompt" },
    { flags: ["--prompt", "--no-prompt"], mode: "no-prompt" },
  ])("uses $mode for $flags in a terminal", async ({ flags, mode }) => {
    process.argv = ["node", "az2aws", "--profile", "test", ...flags];
    await import("./index");
    expect(login.loginAsync).toHaveBeenCalledTimes(1);
    expect(vi.mocked(login.loginAsync).mock.calls[0][3]).toBe(mode);
  });

  it.each([false, true])(
    "honors --prompt=%s for all profiles",
    async (prompt) => {
      process.argv = [
        "node",
        "az2aws",
        "--all-profiles",
        ...(prompt ? ["--prompt"] : []),
      ];
      await import("./index");
      expect(login.loginAll).toHaveBeenCalledTimes(1);
      expect(vi.mocked(login.loginAll).mock.calls[0][2]).toBe(
        prompt ? "prompt" : "auto",
      );
    },
  );

  it.each([
    { flags: [], input: false, output: true },
    { flags: ["--prompt"], input: true, output: false },
    { flags: ["--all-profiles"], input: false, output: false },
  ])(
    "runs unattended with input=$input, output=$output and $flags",
    async ({ flags, input, output }) => {
      mockTerminal(input, output);
      process.argv = ["node", "az2aws", ...flags];
      await import("./index");
      if (flags.includes("--all-profiles")) {
        expect(vi.mocked(login.loginAll).mock.calls[0][2]).toBe("no-prompt");
      } else {
        expect(vi.mocked(login.loginAsync).mock.calls[0][3]).toBe("no-prompt");
      }
    },
  );

  it("keeps profile configuration interactive", async () => {
    process.argv = ["node", "az2aws", "--profile", "test", "--configure"];
    await import("./index");
    expect(configureProfileAsync).toHaveBeenCalledWith("test");
    expect(login.loginAsync).not.toHaveBeenCalled();
  });
});
