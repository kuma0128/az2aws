import fs from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ini from "ini";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockAssumeRoleWithSAML } = vi.hoisted(() => ({
  mockAssumeRoleWithSAML: vi.fn(),
}));

vi.mock("@aws-sdk/client-sts", () => ({
  STS: class MockSTS {
    assumeRoleWithSAML = mockAssumeRoleWithSAML;
  },
}));

const AZURE_ENV_KEYS = [
  "azure_tenant_id",
  "AZURE_TENANT_ID",
  "azure_app_id_uri",
  "AZURE_APP_ID_URI",
  "azure_app_id",
  "AZURE_APP_ID",
  "azure_default_username",
  "AZURE_DEFAULT_USERNAME",
  "azure_default_password",
  "AZURE_DEFAULT_PASSWORD",
  "azure_default_role_arn",
  "AZURE_DEFAULT_ROLE_ARN",
  "azure_default_duration_hours",
  "AZURE_DEFAULT_DURATION_HOURS",
  "azure_duration_hours",
  "AZURE_DURATION_HOURS",
];

describe("login with shared AWS files", () => {
  const originalEnv = { ...process.env };
  let tempDir: string;
  let configPath: string;
  let credentialsPath: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "az2aws-integ-"));
    const awsDir = path.join(tempDir, ".aws");
    configPath = path.join(awsDir, "config");
    credentialsPath = path.join(awsDir, "credentials");
    await mkdir(awsDir, { recursive: true });

    process.env = {
      ...originalEnv,
      HOME: tempDir,
      USERPROFILE: tempDir,
      AWS_CONFIG_FILE: configPath,
      AWS_SHARED_CREDENTIALS_FILE: credentialsPath,
    };
    for (const key of AZURE_ENV_KEYS) {
      delete process.env[key];
    }

    vi.resetModules();
    mockAssumeRoleWithSAML.mockReset();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    await rm(tempDir, { recursive: true, force: true });
  });

  // The cold login import is instrumented by coverage and can exceed 5s on CI.
  it("writes AccessKeyId/SecretAccessKey/SessionToken/Expiration under the expected profile when credentialProcess is false", async () => {
    const profileName = "integration";
    const roleArn = "arn:aws:iam::123456789012:role/TestRole";
    const principalArn = "arn:aws:iam::123456789012:saml-provider/TestProvider";

    const configIni = [
      `[profile ${profileName}]`,
      "region = us-east-1",
      "azure_tenant_id = tenant-xyz",
      "azure_app_id_uri = https://app.example.com",
      `azure_default_role_arn = ${roleArn}`,
      "azure_default_duration_hours = 1",
      "azure_default_remember_me = false",
      "",
    ].join("\n");
    await writeFile(configPath, configIni, "utf8");

    const expectedExpiration = new Date(Date.now() + 60 * 60 * 1000);
    mockAssumeRoleWithSAML.mockResolvedValue({
      Credentials: {
        AccessKeyId: "ASIAIOSFODNN7EXAMPLE",
        SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        SessionToken: "session-token-value",
        Expiration: expectedExpiration,
      },
    });

    const { login } = await import("./login");

    vi.spyOn(login, "_performLoginAsync").mockResolvedValue(
      "fake-saml-response",
    );
    vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
      { roleArn, principalArn },
    ]);
    vi.spyOn(console, "log").mockImplementation(() => {});

    const disableSandbox = true;
    const promptMode = "no-prompt";
    const enableChromeNetworkService = false;
    const awsNoVerifySsl = false;
    const enableChromeSeamlessSso = false;
    const noDisableExtensions = false;
    const disableGpu = true;
    const incognito = false;
    const credentialProcess = false;

    await login.loginAsync(
      profileName,
      "cli",
      disableSandbox,
      promptMode,
      enableChromeNetworkService,
      awsNoVerifySsl,
      enableChromeSeamlessSso,
      noDisableExtensions,
      disableGpu,
      incognito,
      credentialProcess,
    );

    expect(console.log).toHaveBeenCalledWith(
      `Credentials expire at ${expectedExpiration.toISOString()}.`,
    );
    expect(console.log).toHaveBeenCalledWith(
      `Use them with AWS CLI by passing --profile "${profileName}".`,
    );

    const persisted = await readFile(credentialsPath, "utf8");
    expect(persisted.trim()).not.toBe("");

    const parsed = ini.parse(persisted) as Record<
      string,
      Record<string, string>
    >;
    const section = parsed[profileName];
    expect(section).toBeDefined();
    expect(section.aws_access_key_id).toBe("ASIAIOSFODNN7EXAMPLE");
    expect(section.aws_secret_access_key).toBe(
      "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    );
    expect(section.aws_session_token).toBe("session-token-value");
    expect(section.aws_expiration).toBe(expectedExpiration.toISOString());
    expect(new Date(section.aws_expiration).getTime()).toBeGreaterThan(
      Date.now(),
    );

    expect(mockAssumeRoleWithSAML).toHaveBeenCalledTimes(1);
    expect(mockAssumeRoleWithSAML).toHaveBeenCalledWith(
      expect.objectContaining({
        PrincipalArn: principalArn,
        RoleArn: roleArn,
        SAMLAssertion: "fake-saml-response",
        DurationSeconds: 3600,
      }),
    );

    // Verify the real FS preserves 0600 through the atomic rename in
    // awsConfig._saveAsync — fs-mocked unit tests cannot catch regressions here.
    if (process.platform !== "win32") {
      const stats = await stat(credentialsPath);
      expect(stats.mode & 0o777).toBe(0o600);
    }
  }, 30_000);

  describe("first role selection for an automatic-refresh profile", () => {
    const profileName = "team dev";
    const appRole = "arn:aws:iam::123456789012:role/App";
    const otherRole = "arn:aws:iam::123456789012:role/Other";
    const principalArn = "arn:aws:iam::123456789012:saml-provider/Entra";
    const configText = [
      '[profile "team dev"]',
      "azure_tenant_id = tenant",
      "azure_app_id_uri = https://app.example.com",
      'credential_process = az2aws --profile="team dev" --credential-process',
      "",
    ].join("\n");
    const legacy = "[team dev]\naws_access_key_id = old\n";

    async function setup(confirmed: boolean) {
      await writeFile(configPath, configText);
      await writeFile(credentialsPath, legacy);
      const { login } = await import("./login");
      const inquirer = (await import("inquirer")).default;
      vi.spyOn(inquirer, "prompt")
        .mockResolvedValueOnce({ role: appRole })
        .mockResolvedValueOnce({ confirmed });
      const browser = vi
        .spyOn(login, "_performLoginAsync")
        .mockResolvedValue("assertion");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
        { roleArn: otherRole, principalArn },
        { roleArn: appRole, principalArn },
      ]);
      const credentials = {
        AccessKeyId: "ASIATEST",
        SecretAccessKey: "test-secret",
        SessionToken: "test-token",
        Expiration: new Date(Date.now() + 3_600_000),
      };
      mockAssumeRoleWithSAML.mockResolvedValue({ Credentials: credentials });
      const output = vi.spyOn(console, "log").mockImplementation(() => {});
      const run = (credentialProcess = false) =>
        login.loginAsync(
          profileName,
          "cli",
          false,
          "auto",
          false,
          false,
          false,
          false,
          false,
          false,
          credentialProcess,
        );
      return { run, browser, output };
    }

    it("saves the confirmed role and serves its cached session on the next AWS call", async () => {
      const { run, browser, output } = await setup(true);
      await run();
      const { awsConfig } = await import("./awsConfig");
      expect(
        (await awsConfig.getProfileConfigAsync(profileName))
          ?.azure_default_role_arn,
      ).toBe(appRole);
      expect(await readFile(credentialsPath, "utf8")).not.toContain(
        "aws_access_key_id",
      );
      output.mockClear();
      await run(true);
      expect(browser).toHaveBeenCalledTimes(1);
      expect(mockAssumeRoleWithSAML).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ RoleArn: appRole }),
      );
      expect(output).toHaveBeenCalledTimes(1);
      expect(JSON.parse(output.mock.calls[0][0])).toMatchObject({
        Version: 1,
        AccessKeyId: "ASIATEST",
      });
    });

    it("leaves the profile and its existing credentials intact when saving is declined", async () => {
      const { run } = await setup(false);
      await expect(run()).rejects.toThrow("Login canceled");
      expect(mockAssumeRoleWithSAML).not.toHaveBeenCalled();
      expect(await readFile(configPath, "utf8")).toBe(configText);
      expect(await readFile(credentialsPath, "utf8")).toBe(legacy);
    });

    it("preserves a concurrent profile change made before the selected role can be saved", async () => {
      const { run } = await setup(true);
      const changedConfig =
        configText + `azure_default_role_arn = ${otherRole}\n`;
      mockAssumeRoleWithSAML.mockImplementationOnce(async () => {
        await writeFile(configPath, changedConfig);
        return {
          Credentials: {
            AccessKeyId: "ASIATEST",
            SecretAccessKey: "test-secret",
            SessionToken: "test-token",
            Expiration: new Date(Date.now() + 3_600_000),
          },
        };
      });
      await expect(run()).rejects.toThrow("changed during login");
      expect(await readFile(configPath, "utf8")).toBe(changedConfig);
      expect(await readFile(credentialsPath, "utf8")).toBe(legacy);
    });
  });

  it.skipIf(process.platform === "win32")(
    "creates credential temporary files with private permissions before chmod",
    async () => {
      const realWriteFile = fs.writeFile;
      let initialMode: number | undefined;
      vi.spyOn(fs, "writeFile").mockImplementation(
        (file, data, options, callback) => {
          realWriteFile(file, data, options, (error) => {
            if (!error && String(file).endsWith(".tmp"))
              initialMode = fs.statSync(file as string).mode & 0o777;
            callback(error);
          });
        },
      );
      const { awsConfig } = await import("./awsConfig");
      await awsConfig.setProfileCredentialsAsync("permissions", {
        aws_access_key_id: "DUMMY",
        aws_secret_access_key: "dummy",
        aws_session_token: "dummy==",
        aws_expiration: "2030-01-01T00:00:00Z",
      });
      expect(initialMode).toBe(0o600);
    },
  );
});
