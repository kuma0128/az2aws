import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import nodePath from "path";
import {
  login,
  isCertificateAuthRequest,
  configureAutomaticCertificateSelectionAsync,
} from "./login";
import { CLIError } from "./CLIError";
import { withFileLock } from "./fileLock";
import { saveErrorScreenshotAsync } from "./errorScreenshot";

vi.mock("./errorScreenshot", () => ({
  saveErrorScreenshotAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./fileLock", () => ({
  withFileLock: vi.fn(
    (_path: string, operation: (path: string) => Promise<unknown>) =>
      operation(_path),
  ),
}));

vi.mock("inquirer", () => ({
  default: {
    prompt: vi.fn(),
    createPromptModule: vi.fn(),
  },
}));

vi.mock("./awsConfig", () => ({
  awsConfig: {
    getProfileConfigAsync: vi.fn(),
    setProfileCredentialsAsync: vi.fn(),
    getAllProfileNames: vi.fn(),
    getAz2awsProfileNames: vi.fn(),
    isProfileAboutToExpireAsync: vi.fn(),
    hasProfileCredentialsAsync: vi.fn(),
    removeProfileCredentialsAsync: vi.fn(),
  },
}));

vi.mock("./credentialCache", () => ({
  credentialCache: {
    withRefreshLock: vi.fn((_profile: string, refresh: () => Promise<void>) =>
      refresh(),
    ),
    getValidCachedCredentialsAsync: vi.fn(),
    setCachedCredentialsAsync: vi.fn(),
    isCacheFreshAsync: vi.fn(),
  },
}));

const {
  mockSend,
  mockHttpsProxyAgent,
  mockPuppeteerLaunch,
  mockFsMkdir,
  mockFsRm,
  mockFsMkdtemp,
  mockFsReadFile,
  mockFsWriteFile,
  mockDetectSystemChrome,
  mockIsSystemChromeDetectionDisabled,
} = vi.hoisted(() => {
  const mockSend = vi.fn();
  const mockHttpsProxyAgent = vi.fn();
  const mockPuppeteerLaunch = vi.fn();
  const mockFsMkdir = vi.fn();
  const mockFsRm = vi.fn();
  const mockFsMkdtemp = vi.fn(() => "/tmp/mock-az2aws-chromium");
  const mockFsReadFile = vi.fn();
  const mockFsWriteFile = vi.fn();
  const mockDetectSystemChrome = vi.fn();
  const mockIsSystemChromeDetectionDisabled = vi.fn();
  return {
    mockSend,
    mockHttpsProxyAgent,
    mockPuppeteerLaunch,
    mockFsMkdir,
    mockFsRm,
    mockFsMkdtemp,
    mockFsReadFile,
    mockFsWriteFile,
    mockDetectSystemChrome,
    mockIsSystemChromeDetectionDisabled,
  };
});

vi.mock("@aws-sdk/client-sts", () => {
  return {
    STS: class MockSTS {
      assumeRoleWithSAML = mockSend;
    },
  };
});

vi.mock("https-proxy-agent", () => ({
  HttpsProxyAgent: mockHttpsProxyAgent,
}));

vi.mock("puppeteer-core", () => ({
  default: {
    launch: mockPuppeteerLaunch,
  },
}));

vi.mock(import("node:fs"), async (importOriginal) => ({
  ...(await importOriginal()),
  mkdtempSync: mockFsMkdtemp,
}));

vi.mock("fs/promises", () => ({
  default: {
    rm: mockFsRm,
    mkdir: mockFsMkdir,
    readFile: mockFsReadFile,
    writeFile: mockFsWriteFile,
  },
}));

vi.mock("node:timers/promises", () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

// Default behavior (both mocks return undefined): detection enabled but no
// system browser found, so tests exercise the bundled-browser path.
vi.mock("./systemChrome", () => ({
  detectSystemChromeAsync: mockDetectSystemChrome,
  isSystemChromeDetectionDisabled: mockIsSystemChromeDetectionDisabled,
}));

import inquirer from "inquirer";
import { awsConfig, type ProfileConfig } from "./awsConfig";
import { parseAwsIni } from "./awsIni";
import { credentialCache } from "./credentialCache";
import { states } from "./loginStates";
import { paths } from "./paths";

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

function clearAzureEnv() {
  for (const key of AZURE_ENV_KEYS) {
    delete process.env[key];
  }
}

function createEnoentError(): NodeJS.ErrnoException {
  return Object.assign(new Error("ENOENT"), { code: "ENOENT" });
}

describe("login", () => {
  describe("_loadProfileFromEnv", () => {
    const originalEnv = process.env;

    beforeEach(() => {
      process.env = { ...originalEnv };
      clearAzureEnv();
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it("should return empty object when no env vars are set", () => {
      const result = login._loadProfileFromEnv();
      expect(result).toEqual({});
    });

    it("should read lowercase env vars", () => {
      process.env.azure_tenant_id = "tenant-123";
      process.env.azure_app_id_uri = "app-uri";

      const result = login._loadProfileFromEnv();
      expect(result.azure_tenant_id).toBe("tenant-123");
      expect(result.azure_app_id_uri).toBe("app-uri");
    });

    it("should read uppercase env vars", () => {
      process.env.AZURE_TENANT_ID = "tenant-456";
      process.env.AZURE_APP_ID_URI = "app-uri-upper";

      const result = login._loadProfileFromEnv();
      expect(result.azure_tenant_id).toBe("tenant-456");
      expect(result.azure_app_id_uri).toBe("app-uri-upper");
    });

    it("should prefer lowercase env vars over uppercase", () => {
      process.env.azure_tenant_id = "tenant-lower";
      process.env.AZURE_TENANT_ID = "tenant-upper";

      const result = login._loadProfileFromEnv();
      expect(result.azure_tenant_id).toBe("tenant-lower");
    });

    it("should read all supported env vars", () => {
      process.env.AZURE_TENANT_ID = "tenant-id";
      process.env.AZURE_APP_ID_URI = "app-id-uri";
      process.env.AZURE_APP_ID = "app-id";
      process.env.AZURE_DEFAULT_USERNAME = "user@example.com";
      process.env.AZURE_DEFAULT_PASSWORD = "secret";
      process.env.AZURE_DEFAULT_ROLE_ARN = "arn:aws:iam::123456789:role/Test";
      process.env.AZURE_DEFAULT_DURATION_HOURS = "8";
      process.env.AZURE_DURATION_HOURS = "10";

      const result = login._loadProfileFromEnv();
      expect(result.azure_tenant_id).toBe("tenant-id");
      expect(result.azure_app_id_uri).toBe("app-id-uri");
      expect(result.azure_app_id).toBe("app-id");
      expect(result.azure_default_username).toBe("user@example.com");
      expect(result.azure_default_password).toBe("secret");
      expect(result.azure_default_role_arn).toBe(
        "arn:aws:iam::123456789:role/Test",
      );
      expect(result.azure_default_duration_hours).toBe("8");
      expect(result.azure_duration_hours).toBe("10");
    });
  });

  describe("_redactProfileForDebug", () => {
    it("should redact sensitive profile fields while keeping duration visible", () => {
      expect(
        login._redactProfileForDebug({
          azure_tenant_id: "tenant-id",
          azure_app_id_uri: "https://signin.aws.amazon.com/saml#app",
          azure_default_username: "user@example.com",
          azure_default_password: "secret",
          azure_default_role_arn: "arn:aws:iam::123456789012:role/Test",
          azure_default_duration_hours: "8",
        }),
      ).toEqual({
        azure_tenant_id: "[redacted]",
        azure_app_id_uri: "[redacted]",
        azure_default_username: "[redacted]",
        azure_default_password: "[redacted]",
        azure_default_role_arn: "[redacted]",
        azure_default_duration_hours: "8",
      });
    });
  });

  describe("_redactArnForDebug", () => {
    it("should redact the account id and resource name in IAM ARNs", () => {
      expect(
        login._redactArnForDebug("arn:aws:iam::123456789012:role/TestRole"),
      ).toBe("arn:aws:iam::[redacted]:role/[redacted]");
    });

    it("should leave non-IAM ARNs unchanged", () => {
      expect(login._redactArnForDebug("arn:aws:s3:::example-bucket")).toBe(
        "arn:aws:s3:::example-bucket",
      );
    });
  });

  describe("_parseRolesFromSamlResponse", () => {
    it("should parse a single role from SAML response", () => {
      const samlAssertion = Buffer.from(
        `
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
          <Assertion xmlns="urn:oasis:names:tc:SAML:2.0:assertion">
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>arn:aws:iam::123456789012:role/TestRole,arn:aws:iam::123456789012:saml-provider/TestProvider</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </samlp:Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(1);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/TestRole");
      expect(roles[0].principalArn).toBe(
        "arn:aws:iam::123456789012:saml-provider/TestProvider",
      );
    });

    it("should parse multiple roles from SAML response", () => {
      const samlAssertion = Buffer.from(
        `
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
          <Assertion xmlns="urn:oasis:names:tc:SAML:2.0:assertion">
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>arn:aws:iam::123456789012:role/Role1,arn:aws:iam::123456789012:saml-provider/Provider1</AttributeValue>
                <AttributeValue>arn:aws:iam::123456789012:role/Role2,arn:aws:iam::123456789012:saml-provider/Provider2</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </samlp:Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(2);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/Role1");
      expect(roles[1].roleArn).toBe("arn:aws:iam::123456789012:role/Role2");
    });

    it("should handle reversed order (principal first, role second)", () => {
      const samlAssertion = Buffer.from(
        `
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
          <Assertion xmlns="urn:oasis:names:tc:SAML:2.0:assertion">
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>arn:aws:iam::123456789012:saml-provider/TestProvider,arn:aws:iam::123456789012:role/TestRole</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </samlp:Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(1);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/TestRole");
      expect(roles[0].principalArn).toBe(
        "arn:aws:iam::123456789012:saml-provider/TestProvider",
      );
    });

    it("should return empty array when no roles found", () => {
      const samlAssertion = Buffer.from(
        `
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
          <Assertion xmlns="urn:oasis:names:tc:SAML:2.0:assertion">
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/SessionDuration">
                <AttributeValue>3600</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </samlp:Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(0);
    });

    it("should parse namespace-prefixed Attribute elements", () => {
      const samlAssertion = Buffer.from(
        `
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
          <saml2:Assertion xmlns:saml2="urn:oasis:names:tc:SAML:2.0:assertion">
            <saml2:AttributeStatement>
              <saml2:Attribute Name="https://aws.amazon.com/SAML/Attributes/Role" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:unspecified">
                <saml2:AttributeValue xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="xs:string">arn:aws:iam::123456789012:role/TestRole,arn:aws:iam::123456789012:saml-provider/TestProvider</saml2:AttributeValue>
              </saml2:Attribute>
            </saml2:AttributeStatement>
          </saml2:Assertion>
        </samlp:Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(1);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/TestRole");
      expect(roles[0].principalArn).toBe(
        "arn:aws:iam::123456789012:saml-provider/TestProvider",
      );
    });

    it("should ignore other attributes and accept single-quoted Name values", () => {
      const samlAssertion = Buffer.from(
        `
        <Response>
          <Assertion>
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/SessionDuration">
                <AttributeValue>3600</AttributeValue>
              </Attribute>
              <Attribute NameFormat="urn:x" Name='https://aws.amazon.com/SAML/Attributes/Role'>
                <AttributeValue>arn:aws:iam::123456789012:role/TestRole,arn:aws:iam::123456789012:saml-provider/TestProvider</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(1);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/TestRole");
    });

    it("should parse quoted tag delimiters without fabricating Name attributes", () => {
      const samlAssertion = Buffer.from(
        `
        <Response>
          <Assertion>
            <AttributeStatement>
              <!-- A fake role element inside a comment must stay inert:
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>fake-role,fake-provider</AttributeValue>
              </Attribute> -->
              <Attribute FriendlyName="role > principal" Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>arn:aws:iam::123456789012:role/TestRole,arn:aws:iam::123456789012:saml-provider/TestProvider</AttributeValue>
              </Attribute>
              <Attribute FriendlyName="not a role Name='https://aws.amazon.com/SAML/Attributes/Role'" Name="urn:example:other">
                <AttributeValue>fake-role,fake-provider</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </Response>
      `,
      ).toString("base64");

      expect(login._parseRolesFromSamlResponse(samlAssertion)).toEqual([
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
      ]);
    });

    it("should decode XML entities in attribute values", () => {
      const samlAssertion = Buffer.from(
        `
        <Response>
          <Assertion>
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue>arn:aws:iam::123456789012:role/Test&amp;Role,arn:aws:iam::123456789012:saml-provider/Test&#x26;Provider</AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </Response>
      `,
      ).toString("base64");

      const roles = login._parseRolesFromSamlResponse(samlAssertion);

      expect(roles).toHaveLength(1);
      expect(roles[0].roleArn).toBe("arn:aws:iam::123456789012:role/Test&Role");
      expect(roles[0].principalArn).toBe(
        "arn:aws:iam::123456789012:saml-provider/Test&Provider",
      );
    });

    it("should extract CDATA while ignoring XML markup in role values", () => {
      const samlAssertion = Buffer.from(
        `
        <Response>
          <Assertion>
            <AttributeStatement>
              <Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
                <AttributeValue><?source azure?><![CDATA[arn:aws:iam::123456789012:role/TestRole,]]><!-- separator --><![CDATA[arn:aws:iam::123456789012:saml-provider/TestProvider]]></AttributeValue>
              </Attribute>
            </AttributeStatement>
          </Assertion>
        </Response>
      `,
      ).toString("base64");

      expect(login._parseRolesFromSamlResponse(samlAssertion)).toEqual([
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
      ]);
    });
  });

  describe("_createLoginUrlAsync", () => {
    it("should create a valid Azure login URL", async () => {
      const appIdUri = "https://app.example.com";
      const tenantId = "test-tenant-id";
      const assertionConsumerServiceURL = "https://signin.aws.amazon.com/saml";

      const url = await login._createLoginUrlAsync(
        appIdUri,
        tenantId,
        assertionConsumerServiceURL,
      );

      expect(url).toContain(
        `https://login.microsoftonline.com/${tenantId}/saml2`,
      );
      expect(url).toContain("SAMLRequest=");
    });

    it("should include appIdUri and AssertionConsumerServiceURL in decoded SAML request", async () => {
      const appIdUri = "https://verify-app.example.com";
      const tenantId = "verify-tenant";
      const assertionConsumerServiceURL = "https://signin.aws.amazon.com/saml";

      const url = await login._createLoginUrlAsync(
        appIdUri,
        tenantId,
        assertionConsumerServiceURL,
      );

      // Extract and decode SAMLRequest
      const urlObj = new URL(url);
      const samlRequestEncoded = urlObj.searchParams.get("SAMLRequest");
      expect(samlRequestEncoded).not.toBeNull();

      const samlRequestBase64 = decodeURIComponent(samlRequestEncoded!);
      const samlRequestBuffer = Buffer.from(samlRequestBase64, "base64");

      // Inflate the deflated SAML request
      const zlib = await import("zlib");
      const samlRequest = await new Promise<string>((resolve, reject) => {
        zlib.inflateRaw(samlRequestBuffer, (err, result) => {
          if (err) reject(err);
          else resolve(result.toString("utf8"));
        });
      });

      // Verify SAML request contains expected values
      expect(samlRequest).toContain(appIdUri);
      expect(samlRequest).toContain(assertionConsumerServiceURL);
      expect(samlRequest).toContain("samlp:AuthnRequest");
      expect(samlRequest).toContain("Issuer");
    });

    it("escapes the issuer text and endpoint attribute in the actual request", async () => {
      const url = await login._createLoginUrlAsync(
        "https://example.com/?a=1&b=<a>\"'&amp;#team",
        "tenant",
        'https://example.com/saml?q="test"&lang=en',
      );
      const encoded = new URL(url).searchParams.get("SAMLRequest")!;
      const { inflateRawSync } = await import("node:zlib");
      const xml = inflateRawSync(Buffer.from(encoded, "base64")).toString();
      expect(xml).toContain(
        ">https://example.com/?a=1&amp;b=&lt;a&gt;&quot;&apos;&amp;amp;#team</Issuer>",
      );
      expect(xml).toContain(
        'AssertionConsumerServiceURL="https://example.com/saml?q=&quot;test&quot;&amp;lang=en"',
      );
    });

    it("should work with GovCloud SAML endpoint", async () => {
      const appIdUri = "https://gov-app.example.com";
      const tenantId = "gov-tenant";
      const assertionConsumerServiceURL =
        "https://signin.amazonaws-us-gov.com/saml";

      const url = await login._createLoginUrlAsync(
        appIdUri,
        tenantId,
        assertionConsumerServiceURL,
      );

      expect(url).toContain(
        `https://login.microsoftonline.com/${tenantId}/saml2`,
      );
    });

    it("should work with China region SAML endpoint", async () => {
      const appIdUri = "https://cn-app.example.com";
      const tenantId = "cn-tenant";
      const assertionConsumerServiceURL = "https://signin.amazonaws.cn/saml";

      const url = await login._createLoginUrlAsync(
        appIdUri,
        tenantId,
        assertionConsumerServiceURL,
      );

      expect(url).toContain(
        `https://login.microsoftonline.com/${tenantId}/saml2`,
      );
    });

    // Note: zlib.deflateRaw error path test is skipped because:
    // - ESM modules don't allow spying on Node.js built-in modules
    // - The error path is trivial (just rejects with the zlib error)
    // - The implementation at login.ts:246-249 simply passes the error to reject()
  });

  describe("_askUserForRoleAndDurationAsync", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("should throw CLIError when no roles are provided", async () => {
      const error = await login
        ._askUserForRoleAndDurationAsync([], false, "", "1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "No roles found in SAML response.",
      );
    });

    it("should return the only role when single role is provided", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/SingleRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      vi.mocked(inquirer.prompt).mockResolvedValue({ durationHours: "4" });

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        false,
        "",
        "",
      );

      expect(result.role.roleArn).toBe(
        "arn:aws:iam::123456789012:role/SingleRole",
      );
    });

    it("should use default role and duration when noPrompt is true", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/Role1",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider1",
        },
        {
          roleArn: "arn:aws:iam::123456789012:role/Role2",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "arn:aws:iam::123456789012:role/Role2",
        "8",
      );

      expect(result.role.roleArn).toBe("arn:aws:iam::123456789012:role/Role2");
      expect(result.durationHours).toBe(8);
    });

    it("should prompt for role selection when multiple roles and no default", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/Role1",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider1",
        },
        {
          roleArn: "arn:aws:iam::123456789012:role/Role2",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ];

      vi.mocked(inquirer.prompt).mockResolvedValue({
        role: "arn:aws:iam::123456789012:role/Role1",
        durationHours: "2",
      });

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        false,
        "",
        "",
      );

      expect(result.role.roleArn).toBe("arn:aws:iam::123456789012:role/Role1");
      expect(result.durationHours).toBe(2);
      expect(inquirer.prompt).toHaveBeenCalled();
    });

    it("should prompt only for duration when single role with no default duration", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      vi.mocked(inquirer.prompt).mockResolvedValue({ durationHours: "6" });

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        false,
        "",
        "",
      );

      expect(result.role.roleArn).toBe(
        "arn:aws:iam::123456789012:role/OnlyRole",
      );
      expect(result.durationHours).toBe(6);
    });

    it("should not prompt when noPrompt is true with valid defaults", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/DefaultRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "arn:aws:iam::123456789012:role/DefaultRole",
        "12",
      );

      expect(result.role.roleArn).toBe(
        "arn:aws:iam::123456789012:role/DefaultRole",
      );
      expect(result.durationHours).toBe(12);
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    it("should throw when noPrompt is true and multiple roles have no default", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/Role1",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider1",
        },
        {
          roleArn: "arn:aws:iam::123456789012:role/Role2",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ];

      const error = await login
        ._askUserForRoleAndDurationAsync(roles, true, "", "1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "--no-prompt requires azure_default_role_arn when multiple roles are available.",
      );
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    it("should reject the only role when it differs from the configured role in non-interactive mode", async () => {
      await expect(
        login._askUserForRoleAndDurationAsync(
          [
            {
              roleArn: "arn:aws:iam::222222222222:role/Other",
              principalArn: "arn:aws:iam::222222222222:saml-provider/Provider",
            },
          ],
          true,
          "arn:aws:iam::111111111111:role/Expected",
          "1",
        ),
      ).rejects.toThrow("Configured default role ARN was not found");
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    it("should default duration to 1 hour when noPrompt and no default duration", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "",
      );

      expect(result.durationHours).toBe(1);
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    it("should default duration to 1 hour when defaultDurationHours is non-numeric", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "invalid",
      );

      expect(result.durationHours).toBe(1);
    });

    it("should default duration to 1 hour when defaultDurationHours is zero or negative", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      // Test with "0"
      let result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "0",
      );
      expect(result.durationHours).toBe(1);

      // Test with "-5"
      result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "-5",
      );
      expect(result.durationHours).toBe(1);
    });

    it("should default duration to 1 hour when defaultDurationHours exceeds 12", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "13",
      );

      expect(result.durationHours).toBe(1);
    });

    it("should default duration to 1 hour when defaultDurationHours is fractional", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "1.5",
      );

      expect(result.durationHours).toBe(1);
    });

    it("should default duration to 1 hour when defaultDurationHours uses scientific notation", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      const result = await login._askUserForRoleAndDurationAsync(
        roles,
        true,
        "",
        "1e1",
      );

      expect(result.durationHours).toBe(1);
    });

    it("should throw Error when inquirer returns unknown role", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/Role1",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider1",
        },
        {
          roleArn: "arn:aws:iam::123456789012:role/Role2",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ];

      // Inquirer returns a role ARN that doesn't exist
      vi.mocked(inquirer.prompt).mockResolvedValue({
        role: "arn:aws:iam::123456789012:role/NonExistentRole",
        durationHours: "1",
      });

      const error = await login
        ._askUserForRoleAndDurationAsync(roles, false, "", "1")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("Unable to find role");
    });

    it("should throw CLIError when prompted durationHours is not a whole number", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/OnlyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider",
        },
      ];

      vi.mocked(inquirer.prompt).mockResolvedValue({ durationHours: "1.5" });

      const error = await login
        ._askUserForRoleAndDurationAsync(roles, false, "", "")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "Duration hours must be a whole number between 1 and 12",
      );
    });
  });

  describe("_loadProfileAsync", () => {
    const originalEnv = process.env;

    beforeEach(() => {
      vi.clearAllMocks();
      process.env = { ...originalEnv };
      clearAzureEnv();
      vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
      process.env = originalEnv;
      vi.restoreAllMocks();
    });

    it("should throw CLIError when profile does not exist", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(undefined);

      const error = await login
        ._loadProfileAsync("nonexistent")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "Unknown profile 'nonexistent'. You must configure it first with --configure.",
      );
    });

    it("should throw CLIError when profile is missing required fields", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "",
        azure_app_id_uri: "",
        azure_default_username: "",
        azure_default_role_arn: "",
        azure_default_duration_hours: "",
        azure_default_remember_me: false,
        region: "",
      });

      const error = await login
        ._loadProfileAsync("incomplete")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "Profile 'incomplete' is not configured properly.",
      );
    });

    it("should return profile when properly configured", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "test-tenant",
        azure_app_id_uri: "https://app.example.com",
        azure_default_username: "user@example.com",
        azure_default_role_arn: "arn:aws:iam::123456789:role/Test",
        azure_default_duration_hours: "8",
        azure_default_remember_me: true,
        region: "us-west-2",
      });

      const result = await login._loadProfileAsync("valid");

      expect(result.azure_tenant_id).toBe("test-tenant");
      expect(result.azure_app_id_uri).toBe("https://app.example.com");
    });

    it("should override profile values with environment variables", async () => {
      process.env.AZURE_TENANT_ID = "env-tenant";
      process.env.AZURE_DEFAULT_USERNAME = "env-user@example.com";

      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "config-tenant",
        azure_app_id_uri: "https://app.example.com",
        azure_default_username: "config-user@example.com",
        azure_default_role_arn: "",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "",
      });

      const result = await login._loadProfileAsync("envtest");

      expect(result.azure_tenant_id).toBe("env-tenant");
      expect(result.azure_default_username).toBe("env-user@example.com");
    });

    it("should let environment aliases override canonical file settings", async () => {
      clearAzureEnv();
      process.env.AZURE_APP_ID = "environment-app";
      process.env.AZURE_DURATION_HOURS = "10";
      const profile = login._applyProfileEnvironment({
        azure_app_id_uri: "file-app",
        azure_default_duration_hours: "1",
      } as never);
      expect(profile.azure_app_id_uri).toBe("environment-app");
      expect(profile.azure_default_duration_hours).toBe("10");
      process.env.AZURE_APP_ID_URI = "canonical-environment-app";
      expect(login._applyProfileEnvironment(profile).azure_app_id_uri).toBe(
        "canonical-environment-app",
      );
    });

    it.each([
      ["azure_default_duration_hours = '8'\nazure_duration_hours = 12", "8"],
      ["azure_duration_hours = '12'", "12"],
    ])("resolves quoted hours at login from %s", (settings, expected) => {
      const config = parseAwsIni(`[profile dev]\n${settings}\n`, "config");
      const profile = config["profile dev"] as ProfileConfig;
      const hours = () =>
        login._applyProfileEnvironment(profile).azure_default_duration_hours;

      expect(hours()).toBe(expected);
      process.env.AZURE_DURATION_HOURS = "7";
      expect(hours()).toBe("7");
      process.env.AZURE_DEFAULT_DURATION_HOURS = "2";
      expect(hours()).toBe("2");
    });

    it("should normalize canonical quoted profile settings", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "test-tenant",
        azure_app_id_uri: "`https://signin.aws.amazon.com/saml\\#example-prod`",
        azure_default_username: "user@example.com",
        azure_default_role_arn: "arn:aws:iam::123456789:role/Test",
        azure_default_duration_hours: "'8'",
        azure_default_remember_me: true,
        region: "us-west-2",
      });

      const result = await login._loadProfileAsync("valid");

      expect(result.azure_app_id_uri).toBe(
        "https://signin.aws.amazon.com/saml#example-prod",
      );
      expect(result.azure_default_duration_hours).toBe("8");
    });
  });

  describe("listRolesAsync", () => {
    const prefix = "arn:aws:iam::123456789012:";
    const provider = prefix + "saml-provider/Entra";
    const profile: ProfileConfig = {
      azure_tenant_id: "tenant",
      azure_app_id_uri: "app",
      azure_default_username: "",
      azure_default_role_arn: "",
      azure_default_duration_hours: "1",
      azure_default_remember_me: true,
      region: "us-east-1",
    };
    const encode = (values: string[]) =>
      Buffer.from(
        '<Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">' +
          values
            .map((pair) => `<AttributeValue>${pair}</AttributeValue>`)
            .join("") +
          "</Attribute>",
      ).toString("base64");

    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(profile);
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(inquirer.createPromptModule).mockReturnValue(inquirer.prompt);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync");
      vi.spyOn(login, "_assumeRoleAsync").mockRejectedValue(
        new Error("Unexpected STS call"),
      );
      vi.spyOn(login, "_performLoginAsync");
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([true, false])(
      "preserves commas in role paths and names when listing and signing in (role first = %s)",
      async (roleFirst) => {
        const roleArn = prefix + "role/Project,arn:archive/Analyst,Read";
        const assertion = encode([
          roleFirst ? `${roleArn}, ${provider}` : `${provider}, ${roleArn}`,
        ]);
        vi.mocked(login._performLoginAsync).mockResolvedValue(assertion);
        const listed = await login.listRolesAsync("dev", "cli");
        expect(listed).toEqual([roleArn]);
        const roles = login._parseRolesFromSamlResponse(assertion);
        const selected = await login._askUserForRoleAndDurationAsync(
          roles,
          true,
          listed[0],
          "1",
        );
        expect(selected.role).toEqual({ roleArn, principalArn: provider });
      },
    );

    it.each(["", prefix + "role/Removed"])(
      "lists unique role ARNs without using the configured role (%s) or credentials",
      async (defaultRole) => {
        vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
          ...profile,
          azure_default_role_arn: defaultRole,
          credential_process: "az2aws --profile=dev --credential-process",
        });
        const a = prefix + "role/Division/Team/Analyst,Read";
        const b = prefix + "role/PowerUser";
        const assertion = encode([
          `${provider}, ${b}`,
          `${a},${provider}`,
          `${provider},${a}`,
          "broken",
          `${provider},${provider}`,
          `${provider},${b}&#10;untrusted`,
          `${provider},arn:aws:iam::111111111111:role/WrongAccount`,
        ]);
        vi.mocked(login._performLoginAsync).mockResolvedValue(assertion);

        await expect(
          login.listRolesAsync("dev", "cli", { noPrompt: true }),
        ).resolves.toEqual([a, b]);

        expect(inquirer.createPromptModule).toHaveBeenCalledWith({
          output: process.stderr,
        });
        expect(
          vi.mocked(login._performLoginAsync).mock.calls[0][13],
        ).toMatchObject({ prompt: inquirer.prompt });
        expect(console.log).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalledExactlyOnceWith(
          "Ignored 4 invalid SAML role mappings.",
        );
        expect(
          JSON.stringify(vi.mocked(console.error).mock.calls),
        ).not.toContain(assertion);
        expect(login._askUserForRoleAndDurationAsync).not.toHaveBeenCalled();
        expect(login._assumeRoleAsync).not.toHaveBeenCalled();
        expect(
          credentialCache.getValidCachedCredentialsAsync,
        ).not.toHaveBeenCalled();
        expect(
          credentialCache.setCachedCredentialsAsync,
        ).not.toHaveBeenCalled();
        expect(awsConfig.setProfileCredentialsAsync).not.toHaveBeenCalled();
        expect(awsConfig.removeProfileCredentialsAsync).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["aws-cn", "cn-north-1"],
      ["aws-us-gov", "us-gov-west-1"],
    ])(
      "preserves the %s partition and browser options",
      async (partition, region) => {
        vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
          ...profile,
          region,
        });
        const arn = `arn:${partition}:iam::123456789012:`;
        vi.mocked(login._performLoginAsync).mockResolvedValue(
          encode([`${arn}role/Reader,${arn}saml-provider/Entra`]),
        );
        await expect(
          login.listRolesAsync("dev", "gui", { incognito: true }),
        ).resolves.toEqual([arn + "role/Reader"]);
        const args = vi.mocked(login._performLoginAsync).mock.calls[0];
        expect(args[1]).toBe(false);
        expect(args[3]).toBe(false);
        expect(args[11]).toBe(true);
      },
    );

    it("distinguishes missing role mappings from invalid ones", async () => {
      vi.mocked(login._performLoginAsync).mockResolvedValue(encode([]));
      await expect(login.listRolesAsync("dev", "cli")).rejects.toThrow(
        "No roles found in SAML response.",
      );
      expect(console.log).not.toHaveBeenCalled();
      expect(console.warn).not.toHaveBeenCalled();
    });

    it("stops sign-in if a mapping pairs two providers instead of a role and provider", () => {
      const assertion = encode([
        `${prefix}role/Reader,${provider}`,
        `${provider},${provider}`,
      ]);
      expect(() => login._parseRolesFromSamlResponse(assertion)).toThrow(
        "Invalid role mapping in SAML response.",
      );
    });

    it("reports only the count when all role mappings are invalid", async () => {
      const assertion = encode(["private-content", provider]);
      vi.mocked(login._performLoginAsync).mockResolvedValue(assertion);
      await expect(login.listRolesAsync("dev", "cli")).rejects.toThrow(
        "No valid AWS roles found. Ignored 2 invalid SAML role mappings.",
      );
      expect(console.log).not.toHaveBeenCalled();
      expect(console.warn).not.toHaveBeenCalled();
      expect(login._assumeRoleAsync).not.toHaveBeenCalled();
      expect(() => login._parseRolesFromSamlResponse(assertion)).toThrow(
        "Invalid role mapping in SAML response.",
      );
    });
  });

  describe("loginAsync region logging", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
      ]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role: {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        durationHours: 1,
      });
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should log region defaults when region is not set", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith(
        "Using AWS region (from AWS SDK defaults)",
      );
      expect(console.warn).not.toHaveBeenCalled();
    });

    it("should warn when GovCloud region is set", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-gov-west-1",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith(
        "Using AWS region us-gov-west-1",
      );
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining("GovCloud region detected in profile"),
      );
    });

    it("should log standard region without warning", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith("Using AWS region us-east-1");
      expect(console.warn).not.toHaveBeenCalled();
    });
  });

  describe("loginAsync mode handling", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
      ]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role: {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        durationHours: 1,
      });
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("passes explicit screenshot consent to browser login", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });
      await login.loginAsync(
        "default",
        "cli",
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        "chosen.png",
      );
      const context = vi.mocked(login._performLoginAsync).mock.calls[0][13];
      expect(context).toMatchObject({ screenshotOnError: "chosen.png" });
    });

    it("should throw CLIError for invalid mode", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });

      const error = await login
        .loginAsync(
          "default",
          "invalid-mode",
          true,
          true,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe("Invalid mode");
    });

    it("should use China SAML endpoint for cn- region", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "cn-north-1",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith(
        "Using AWS SAML endpoint",
        "https://signin.amazonaws.cn/saml",
      );
    });

    it("should use GovCloud SAML endpoint for us-gov- region", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-gov-east-1",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith(
        "Using AWS SAML endpoint",
        "https://signin.amazonaws-us-gov.com/saml",
      );
    });

    it("should use standard SAML endpoint for standard regions", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "ap-northeast-1",
      });

      await login.loginAsync(
        "default",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      );

      expect(console.log).toHaveBeenCalledWith(
        "Using AWS SAML endpoint",
        "https://signin.aws.amazon.com/saml",
      );
    });
  });

  describe("loginAsync credential_process mode", () => {
    const role = {
      roleArn: "arn:aws:iam::123456789012:role/TestRole",
      principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
    };
    const credentials = {
      aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
      aws_secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      aws_session_token: "session-token",
      aws_expiration: "2024-01-01T00:00:00.000Z",
    };
    const profile = {
      azure_tenant_id: "tenant",
      azure_app_id_uri: "app",
      azure_default_username: "user",
      azure_default_role_arn: "role",
      azure_default_duration_hours: "1",
      azure_default_remember_me: false,
      region: "us-east-1",
    };
    beforeEach(() => {
      vi.clearAllMocks();
      for (const key of AZURE_ENV_KEYS) {
        vi.stubEnv(key, "");
      }
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(profile);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    it("should force noPrompt, avoid profile writes, and emit JSON to stdout", async () => {
      const performLoginSpy = vi
        .spyOn(login, "_performLoginAsync")
        .mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([role]);
      const askUserSpy = vi
        .spyOn(login, "_askUserForRoleAndDurationAsync")
        .mockResolvedValue({
          role,
          durationHours: 1,
        });
      const assumeRoleSpy = vi
        .spyOn(login, "_assumeRoleAsync")
        .mockResolvedValue(credentials);

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      );

      expect(performLoginSpy.mock.calls[0][4]).toBe(true);
      expect(askUserSpy.mock.calls[0][1]).toBe(true);
      expect(assumeRoleSpy.mock.calls[0][6]).toBe(false);
      expect(console.error).toHaveBeenCalledWith("Using AWS region us-east-1");
      expect(console.error).toHaveBeenCalledWith(
        "Using AWS SAML endpoint",
        "https://signin.aws.amazon.com/saml",
      );
      expect(console.error).toHaveBeenCalledWith(
        `Signed in to AWS role ${role.roleArn}.`,
      );
      expect(console.log).toHaveBeenCalledTimes(1);
      expect(
        JSON.parse(vi.mocked(console.log).mock.calls[0][0] as string),
      ).toEqual({
        Version: 1,
        AccessKeyId: credentials.aws_access_key_id,
        SecretAccessKey: credentials.aws_secret_access_key,
        SessionToken: credentials.aws_session_token,
        Expiration: credentials.aws_expiration,
      });
    });

    it.each([
      {
        noPrompt: true,
        roleCount: 1,
        wired: false,
        outcome: "success",
        showRole: true,
      },
      {
        noPrompt: true,
        roleCount: 2,
        wired: false,
        outcome: "success",
        showRole: true,
      },
      {
        noPrompt: false,
        roleCount: 1,
        wired: false,
        outcome: "success",
        showRole: true,
      },
      {
        noPrompt: false,
        roleCount: 2,
        wired: false,
        outcome: "success",
        showRole: false,
      },
      {
        noPrompt: false,
        roleCount: 2,
        wired: true,
        outcome: "success",
        showRole: true,
      },
      {
        noPrompt: true,
        roleCount: 1,
        wired: false,
        outcome: "missing",
        showRole: false,
      },
      {
        noPrompt: true,
        roleCount: 1,
        wired: false,
        outcome: "failure",
        showRole: false,
      },
      {
        noPrompt: false,
        roleCount: 1,
        wired: false,
        outcome: "missing",
        showRole: false,
      },
      {
        noPrompt: false,
        roleCount: 1,
        wired: false,
        outcome: "failure",
        showRole: false,
      },
      {
        noPrompt: false,
        roleCount: 2,
        wired: true,
        outcome: "missing",
        showRole: false,
      },
      {
        noPrompt: false,
        roleCount: 2,
        wired: true,
        outcome: "failure",
        showRole: false,
      },
    ])(
      "reports an automatically selected role after SSO: $outcome, noPrompt=$noPrompt, roles=$roleCount, wired=$wired",
      async ({ noPrompt, roleCount, wired, outcome, showRole }) => {
        vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
          ...profile,
          azure_default_role_arn: role.roleArn,
          ...(wired
            ? {
                credential_process:
                  "az2aws --profile default --credential-process",
              }
            : {}),
        });
        vi.mocked(credentialCache.setCachedCredentialsAsync).mockResolvedValue(
          true,
        );
        vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
        vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue(
          roleCount === 1
            ? [role]
            : [
                {
                  ...role,
                  roleArn: "arn:aws:iam::123456789012:role/OtherRole",
                },
                role,
              ],
        );
        vi.mocked(inquirer.prompt).mockResolvedValue({
          role: role.roleArn,
          durationHours: "1",
        });
        const assumeRole = vi.spyOn(login, "_assumeRoleAsync");
        if (outcome === "failure")
          assumeRole.mockRejectedValue(new Error("STS rejected login"));
        else
          assumeRole.mockResolvedValue(
            outcome === "success" ? credentials : undefined,
          );

        const result = login.loginAsync(
          "default",
          "cli",
          true,
          noPrompt,
          false,
          false,
          false,
          false,
        );
        if (outcome === "failure")
          await expect(result).rejects.toThrow("STS rejected login");
        else if (outcome === "missing" && wired)
          await expect(result).rejects.toThrow(
            "Unable to retrieve credentials.",
          );
        else await result;

        if (noPrompt || wired) {
          expect(inquirer.prompt).not.toHaveBeenCalled();
        } else {
          expect(inquirer.prompt).toHaveBeenCalledWith(
            roleCount === 1
              ? [expect.objectContaining({ name: "durationHours" })]
              : [
                  expect.objectContaining({ name: "role" }),
                  expect.objectContaining({ name: "durationHours" }),
                ],
          );
        }

        const message = `Signed in to AWS role ${role.roleArn}.`;
        if (showRole) expect(console.log).toHaveBeenCalledWith(message);
        else expect(console.log).not.toHaveBeenCalledWith(message);
        expect(console.error).not.toHaveBeenCalledWith(message);
      },
    );

    it("should mention credential-process when a default role ARN is required", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });
      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
        role,
        {
          roleArn: "arn:aws:iam::123456789012:role/OtherRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ]);
      const assumeRoleSpy = vi.spyOn(login, "_assumeRoleAsync");

      const error = await login
        .loginAsync(
          "default",
          "cli",
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          true,
        )
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "--credential-process requires azure_default_role_arn when multiple roles are available.",
      );
      expect(assumeRoleSpy).not.toHaveBeenCalled();
    });

    it("should serve cached credentials without performing a login", async () => {
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(credentials);
      const performLoginSpy = vi.spyOn(login, "_performLoginAsync");

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      );

      expect(performLoginSpy).not.toHaveBeenCalled();
      expect(
        credentialCache.getValidCachedCredentialsAsync,
      ).toHaveBeenCalledWith("default", profile);
      expect(credentialCache.setCachedCredentialsAsync).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledTimes(1);
      expect(console.error).not.toHaveBeenCalledWith(
        `Signed in to AWS role ${role.roleArn}.`,
      );
      expect(
        JSON.parse(vi.mocked(console.log).mock.calls[0][0] as string),
      ).toEqual({
        Version: 1,
        AccessKeyId: credentials.aws_access_key_id,
        SecretAccessKey: credentials.aws_secret_access_key,
        SessionToken: credentials.aws_session_token,
        Expiration: credentials.aws_expiration,
      });
    });

    it("returns a cache hit before taking either lock for a remembered profile", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...profile,
        azure_default_remember_me: true,
      });
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(credentials);
      await login.loginAsync(
        "default",
        "cli",
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        true,
      );
      expect(credentialCache.withRefreshLock).not.toHaveBeenCalled();
      expect(withFileLock).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledTimes(1);
      expect(
        JSON.parse(vi.mocked(console.log).mock.calls[0][0] as string)
          .AccessKeyId,
      ).toBe(credentials.aws_access_key_id);
    });

    it("rechecks a waiting process's cache before waiting on the saved browser", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...profile,
        azure_default_remember_me: true,
      });
      vi.mocked(credentialCache.getValidCachedCredentialsAsync)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(credentials);
      await login.loginAsync(
        "default",
        "cli",
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        true,
      );
      expect(credentialCache.withRefreshLock).toHaveBeenCalledWith(
        "default",
        expect.any(Function),
        expect.any(Number),
      );
      expect(withFileLock).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledTimes(1);
    });

    it("also rechecks the cache after taking the saved browser lock", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...profile,
        azure_default_remember_me: true,
      });
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(undefined);
      const browser = vi.spyOn(login, "_performLoginAsync");
      vi.mocked(withFileLock).mockImplementationOnce(
        async (_path, operation) => {
          expect(
            credentialCache.getValidCachedCredentialsAsync,
          ).toHaveBeenCalledTimes(2);
          vi.mocked(
            credentialCache.getValidCachedCredentialsAsync,
          ).mockResolvedValue(credentials);
          return operation(_path);
        },
      );
      await login.loginAsync(
        "default",
        "cli",
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        true,
      );
      expect(browser).not.toHaveBeenCalled();
      expect(
        JSON.parse(vi.mocked(console.log).mock.calls[0][0] as string)
          .AccessKeyId,
      ).toBe(credentials.aws_access_key_id);
    });

    it("should validate mode before consulting the credential cache", async () => {
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(credentials);

      await expect(
        login.loginAsync(
          "default",
          "invalid-mode",
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          true,
        ),
      ).rejects.toThrow("Invalid mode");

      expect(
        credentialCache.getValidCachedCredentialsAsync,
      ).not.toHaveBeenCalled();
    });

    it("should bypass the cache when forceRefresh is set", async () => {
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(credentials);
      const performLoginSpy = vi
        .spyOn(login, "_performLoginAsync")
        .mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([role]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role,
        durationHours: 1,
      });
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(credentials);

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        true,
      );

      expect(
        credentialCache.getValidCachedCredentialsAsync,
      ).not.toHaveBeenCalled();
      expect(credentialCache.withRefreshLock).toHaveBeenCalledWith(
        "default",
        expect.any(Function),
        expect.any(Number),
      );
      expect(performLoginSpy).toHaveBeenCalled();
    });

    it("should cache credentials after a fresh credential_process login", async () => {
      vi.mocked(
        credentialCache.getValidCachedCredentialsAsync,
      ).mockResolvedValue(undefined);
      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([role]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role,
        durationHours: 1,
      });
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(credentials);

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      );

      expect(credentialCache.setCachedCredentialsAsync).toHaveBeenCalledWith(
        "default",
        credentials,
        profile,
      );
    });
  });

  describe("loginAsync with credential_process-wired profiles", () => {
    const role = {
      roleArn: "arn:aws:iam::123456789012:role/TestRole",
      principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
    };
    const credentials = {
      aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
      aws_secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      aws_session_token: "session-token",
      aws_expiration: "2024-01-01T00:00:00.000Z",
    };
    const wiredProfile = {
      azure_tenant_id: "tenant",
      azure_app_id_uri: "app",
      azure_default_username: "user",
      azure_default_role_arn: "role",
      azure_default_duration_hours: "1",
      azure_default_remember_me: false,
      region: "us-east-1",
      credential_process: "az2aws --profile default --credential-process",
    };

    beforeEach(() => {
      vi.clearAllMocks();
      for (const key of AZURE_ENV_KEYS) {
        vi.stubEnv(key, "");
      }
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([role]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role,
        durationHours: 1,
      });
      vi.mocked(credentialCache.setCachedCredentialsAsync).mockResolvedValue(
        true,
      );
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    it("should cache instead of writing the credentials file when wired to az2aws", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(
        wiredProfile,
      );
      const assumeRoleSpy = vi
        .spyOn(login, "_assumeRoleAsync")
        .mockResolvedValue(credentials);

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(assumeRoleSpy.mock.calls[0][6]).toBe(false);
      expect(
        vi.mocked(login._askUserForRoleAndDurationAsync).mock.calls[0][1],
      ).toBe(true);
      expect(
        vi.mocked(login._askUserForRoleAndDurationAsync).mock.calls[0][4],
      ).toBe("--credential-process");
      expect(credentialCache.setCachedCredentialsAsync).toHaveBeenCalledWith(
        "default",
        credentials,
        wiredProfile,
      );
      expect(awsConfig.removeProfileCredentialsAsync).toHaveBeenCalledWith(
        "default",
      );
    });

    it("should throw when the wired login yields no credentials", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(
        wiredProfile,
      );
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(undefined);

      const error = await login
        .loginAsync(
          "default",
          "cli",
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "Unable to retrieve credentials.",
      );
      expect(awsConfig.removeProfileCredentialsAsync).not.toHaveBeenCalled();
    });

    it("should keep shared credentials when the cache write fails", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(
        wiredProfile,
      );
      vi.spyOn(login, "_assumeRoleAsync").mockResolvedValue(credentials);
      vi.mocked(credentialCache.setCachedCredentialsAsync).mockResolvedValue(
        false,
      );

      await expect(
        login.loginAsync(
          "default",
          "cli",
          true,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
        ),
      ).rejects.toThrow("Unable to persist the credential cache");
      expect(awsConfig.removeProfileCredentialsAsync).not.toHaveBeenCalled();
    });

    it("should keep writing the credentials file when credential_process points at another tool", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
        credential_process: "aws-vault export --format=json myprofile",
      });
      const assumeRoleSpy = vi
        .spyOn(login, "_assumeRoleAsync")
        .mockResolvedValue(credentials);

      await login.loginAsync(
        "default",
        "cli",
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(assumeRoleSpy.mock.calls[0][6]).toBe(true);
      expect(credentialCache.setCachedCredentialsAsync).not.toHaveBeenCalled();
      expect(awsConfig.removeProfileCredentialsAsync).not.toHaveBeenCalled();
    });
  });

  describe("_isManagedByCredentialProcess", () => {
    const baseProfile = {
      azure_tenant_id: "tenant",
      azure_app_id_uri: "app",
      azure_default_username: "user",
      azure_default_role_arn: "role",
      azure_default_duration_hours: "1",
      azure_default_remember_me: false,
      region: "us-east-1",
    };

    it("should detect an az2aws credential_process entry", () => {
      expect(
        login._isManagedByCredentialProcess({
          ...baseProfile,
          credential_process:
            "az2aws --profile my-profile --credential-process",
        }),
      ).toBe(true);
    });

    it("should reject an az2aws entry wired to a different profile", () => {
      expect(
        login._isManagedByCredentialProcess(
          {
            ...baseProfile,
            credential_process: "az2aws --profile=other --credential-process",
          },
          "myprofile",
        ),
      ).toBe(false);
    });

    it("should ignore entries pointing at other tools", () => {
      expect(
        login._isManagedByCredentialProcess({
          ...baseProfile,
          credential_process: "aws-vault export --format=json myprofile",
        }),
      ).toBe(false);
    });

    it("should ignore similarly named executables and flag substrings", () => {
      expect(
        login._isManagedByCredentialProcess({
          ...baseProfile,
          credential_process:
            "my-az2aws-helper --profile myprofile --credential-process",
        }),
      ).toBe(false);
      expect(
        login._isManagedByCredentialProcess({
          ...baseProfile,
          credential_process:
            "az2aws --profile myprofile --credential-process-helper",
        }),
      ).toBe(false);
    });

    it("should ignore profiles without credential_process", () => {
      expect(login._isManagedByCredentialProcess({ ...baseProfile })).toBe(
        false,
      );
    });
  });

  describe("loginAll", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(undefined);
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("passes screenshot consent when logging into all profiles", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue(["default"]);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);
      await login.loginAll(
        "cli",
        false,
        true,
        false,
        false,
        true,
        false,
        false,
        false,
        "chosen.png",
      );
      expect(loginAsyncSpy.mock.calls[0][11]).toBe("chosen.png");
    });

    it("should not call loginAsync when no profiles are configured", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([]);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(loginAsyncSpy).not.toHaveBeenCalled();
    });

    it("should iterate over all profiles with forceRefresh=true and skip expiration check", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "profile1",
        "profile2",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(false);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        true, // forceRefresh
        false,
        false,
        false,
      );

      // When forceRefresh is true, isProfileAboutToExpireAsync should not be called
      expect(awsConfig.isProfileAboutToExpireAsync).not.toHaveBeenCalled();
      expect(loginAsyncSpy).toHaveBeenCalledTimes(2);
      expect(loginAsyncSpy).toHaveBeenCalledWith(
        "profile1",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
      );
      expect(loginAsyncSpy).toHaveBeenCalledWith(
        "profile2",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
      );
    });

    it("should skip profiles that are not about to expire when forceRefresh=false", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "profile1",
        "profile2",
        "profile3",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync)
        .mockResolvedValueOnce(true) // profile1 is about to expire
        .mockResolvedValueOnce(false) // profile2 is not
        .mockResolvedValueOnce(true); // profile3 is about to expire
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false, // forceRefresh
        false,
        false,
        false,
      );

      expect(loginAsyncSpy).toHaveBeenCalledTimes(2);
      expect(loginAsyncSpy).toHaveBeenCalledWith(
        "profile1",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
      );
      expect(loginAsyncSpy).toHaveBeenCalledWith(
        "profile3",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
      );
    });

    it("should not call loginAsync when all profiles are not about to expire", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "profile1",
        "profile2",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(false);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false, // forceRefresh
        false,
        false,
        false,
      );

      expect(loginAsyncSpy).not.toHaveBeenCalled();
    });

    it("should propagate error when loginAsync throws", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "profile1",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(true);
      const loginError = new Error("Login failed");
      vi.spyOn(login, "loginAsync").mockRejectedValue(loginError);

      const error = await login
        .loginAll("cli", true, true, false, false, true, false, false, false)
        .catch((e: unknown) => e);

      expect(error).toBe(loginError);
      expect((error as Error).message).toBe("Login failed");
    });

    it("should propagate error when isProfileAboutToExpireAsync throws", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "profile1",
      ]);
      const expireError = new Error("Failed to check expiration");
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockRejectedValue(
        expireError,
      );
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      const error = await login
        .loginAll("cli", true, true, false, false, false, false, false, false)
        .catch((e: unknown) => e);

      expect(error).toBe(expireError);
      expect((error as Error).message).toBe("Failed to check expiration");
      expect(loginAsyncSpy).not.toHaveBeenCalled();
    });

    it("should only iterate over az2aws-configured profiles returned by getAz2awsProfileNames", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "az2awsProfile",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(true);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(awsConfig.getAz2awsProfileNames).toHaveBeenCalled();
      expect(loginAsyncSpy).toHaveBeenCalledTimes(1);
      expect(loginAsyncSpy).toHaveBeenCalledWith(
        "az2awsProfile",
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
      );
    });
  });

  describe("loginAll credential cache handling", () => {
    const baseProfile = {
      azure_tenant_id: "tenant",
      azure_app_id_uri: "app",
      azure_default_username: "user",
      azure_default_role_arn: "role",
      azure_default_duration_hours: "1",
      azure_default_remember_me: false,
      region: "us-east-1",
    };

    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue(undefined);
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should skip profiles whose credential cache is still fresh", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "wired-profile",
        "stale-profile",
      ]);
      vi.mocked(awsConfig.getProfileConfigAsync).mockImplementation(
        async (profileName) => ({
          ...baseProfile,
          credential_process: `az2aws --profile ${profileName} --credential-process`,
        }),
      );
      vi.mocked(credentialCache.isCacheFreshAsync)
        .mockResolvedValueOnce(true) // wired-profile: cache fresh
        .mockResolvedValueOnce(false); // stale-profile: cache stale
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(loginAsyncSpy).toHaveBeenCalledTimes(1);
      expect(loginAsyncSpy.mock.calls[0][0]).toBe("stale-profile");
      expect(awsConfig.isProfileAboutToExpireAsync).not.toHaveBeenCalled();
    });

    it("should not consult the cache when the credentials file is fresh", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "fresh-profile",
      ]);
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(false);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(credentialCache.isCacheFreshAsync).not.toHaveBeenCalled();
      expect(loginAsyncSpy).not.toHaveBeenCalled();
    });

    it("should ignore a fresh cache for a classic profile", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "classic-profile",
      ]);
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...baseProfile,
      });
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(true);
      vi.mocked(credentialCache.isCacheFreshAsync).mockResolvedValue(true);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(credentialCache.isCacheFreshAsync).not.toHaveBeenCalled();
      expect(loginAsyncSpy).toHaveBeenCalledTimes(1);
    });

    it("should ignore shared credentials for a credential-process profile", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "wired-profile",
      ]);
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...baseProfile,
        credential_process:
          "az2aws --profile wired-profile --credential-process",
      });
      vi.mocked(awsConfig.isProfileAboutToExpireAsync).mockResolvedValue(false);
      vi.mocked(credentialCache.isCacheFreshAsync).mockResolvedValue(false);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(awsConfig.isProfileAboutToExpireAsync).not.toHaveBeenCalled();
      expect(credentialCache.isCacheFreshAsync).toHaveBeenCalledWith(
        "wired-profile",
        expect.objectContaining({
          credential_process:
            "az2aws --profile wired-profile --credential-process",
        }),
      );
      expect(loginAsyncSpy).toHaveBeenCalledTimes(1);
    });

    it("should retry login while legacy credentials still shadow the cache", async () => {
      vi.mocked(awsConfig.getAz2awsProfileNames).mockResolvedValue([
        "wired-profile",
      ]);
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        ...baseProfile,
        credential_process:
          "az2aws --profile=wired-profile --credential-process",
      });
      vi.mocked(awsConfig.hasProfileCredentialsAsync).mockResolvedValue(true);
      vi.mocked(credentialCache.isCacheFreshAsync).mockResolvedValue(true);
      const loginAsyncSpy = vi
        .spyOn(login, "loginAsync")
        .mockResolvedValue(undefined);

      await login.loginAll(
        "cli",
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      );

      expect(credentialCache.isCacheFreshAsync).not.toHaveBeenCalled();
      expect(loginAsyncSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("_askUserForRoleAndDurationAsync error cases", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should throw CLIError when defaultRoleArn is not found in roles", async () => {
      const roles = [
        {
          roleArn: "arn:aws:iam::123456789012:role/Role1",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider1",
        },
        {
          roleArn: "arn:aws:iam::123456789012:role/Role2",
          principalArn: "arn:aws:iam::123456789012:saml-provider/Provider2",
        },
      ];

      const error = await login
        ._askUserForRoleAndDurationAsync(
          roles,
          true,
          "arn:aws:iam::123456789012:role/NonExistentRole",
          "1",
        )
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toBe(
        "Configured default role ARN was not found in the SAML response.",
      );
    });
  });

  describe("_assumeRoleAsync", () => {
    const originalEnv = process.env;

    beforeEach(() => {
      vi.clearAllMocks();
      process.env = { ...originalEnv };
      delete process.env.https_proxy;
      delete process.env.HTTPS_PROXY;
      delete process.env.http_proxy;
      delete process.env.HTTP_PROXY;
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(login, "_createHttpsProxyAgentAsync").mockImplementation(
        async (proxyUrl, proxyOptions) => {
          mockHttpsProxyAgent(proxyUrl, proxyOptions);
          return {} as Awaited<
            ReturnType<typeof login._createHttpsProxyAgentAsync>
          >;
        },
      );
      mockSend.mockResolvedValue({
        Credentials: {
          AccessKeyId: "AKIAIOSFODNN7EXAMPLE",
          SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
          SessionToken: "session-token",
          Expiration: new Date("2024-01-01T00:00:00Z"),
        },
      });
    });

    afterEach(() => {
      process.env = originalEnv;
      vi.restoreAllMocks();
    });

    it("should use HttpsProxyAgent with rejectUnauthorized:false when both proxy and noVerifySsl are set", async () => {
      process.env.https_proxy = "http://proxy.example.com:8080";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        true, // awsNoVerifySsl
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8080",
        { rejectUnauthorized: false },
      );
    });

    it("should use HttpsProxyAgent without rejectUnauthorized when only proxy is set", async () => {
      process.env.https_proxy = "http://proxy.example.com:8080";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false, // awsNoVerifySsl
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8080",
        {},
      );
    });

    it("should use http_proxy when https_proxy is not set", async () => {
      process.env.http_proxy = "http://proxy.example.com:8081";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8081",
        {},
      );
    });

    it("should prefer https_proxy over http_proxy", async () => {
      process.env.https_proxy = "http://proxy.example.com:8080";
      process.env.http_proxy = "http://proxy.example.com:8081";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8080",
        {},
      );
    });

    it("should use HTTPS_PROXY when lowercase is not set", async () => {
      process.env.HTTPS_PROXY = "http://proxy.example.com:8082";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8082",
        {},
      );
    });

    it("should prefer https_proxy over HTTPS_PROXY", async () => {
      process.env.https_proxy = "http://proxy.example.com:8080";
      process.env.HTTPS_PROXY = "http://proxy.example.com:8083";

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).toHaveBeenCalledWith(
        "http://proxy.example.com:8080",
        {},
      );
    });

    it("should not use HttpsProxyAgent when proxy is not set", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(mockHttpsProxyAgent).not.toHaveBeenCalled();
    });

    it("should show warning when noVerifySsl is true", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        true, // awsNoVerifySsl
        "us-east-1",
      );

      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining("SSL certificate verification is disabled"),
      );
    });

    it("should not use HttpsProxyAgent when noVerifySsl is true without proxy", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        true, // awsNoVerifySsl
        "us-east-1",
      );

      // When noVerifySsl is true without proxy, it uses https.Agent instead of HttpsProxyAgent
      expect(mockHttpsProxyAgent).not.toHaveBeenCalled();
      expect(awsConfig.setProfileCredentialsAsync).toHaveBeenCalled();
    });

    it("should return early when Credentials is not returned", async () => {
      mockSend.mockResolvedValue({});

      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(awsConfig.setProfileCredentialsAsync).not.toHaveBeenCalled();
    });

    it("should return credentials without writing when writeProfile is false", async () => {
      const result = await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
        false,
      );

      expect(result).toMatchObject({
        aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
        aws_secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        aws_session_token: "session-token",
      });
      expect(awsConfig.setProfileCredentialsAsync).not.toHaveBeenCalled();
      expect(console.log).not.toHaveBeenCalledWith(
        "Credentials expire at 2024-01-01T00:00:00.000Z.",
      );
    });

    it("should save credentials with correct values", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        2,
        false,
        "us-east-1",
      );

      expect(awsConfig.setProfileCredentialsAsync).toHaveBeenCalledWith(
        "test-profile",
        {
          aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
          aws_secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
          aws_session_token: "session-token",
          aws_expiration: "2024-01-01T00:00:00.000Z",
        },
      );
    });

    it("should log the assuming-role message with the region", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        2,
        false,
        "us-east-1",
      );

      expect(console.log).toHaveBeenCalledWith(
        "Assuming selected role in region us-east-1...",
      );
    });

    it("should print a profile-ready confirmation after saving credentials", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        2,
        false,
        "us-east-1",
      );

      expect(console.log).toHaveBeenCalledWith(
        "Credentials expire at 2024-01-01T00:00:00.000Z.",
      );
      expect(console.log).toHaveBeenCalledWith(
        'Use them with AWS CLI by passing --profile "test-profile".',
      );
    });

    it("should call assumeRoleWithSAML with correct parameters", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-saml-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/MyRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/MyProvider",
        },
        4, // 4 hours
        false,
        "ap-northeast-1",
      );

      expect(mockSend).toHaveBeenCalledWith({
        PrincipalArn: "arn:aws:iam::123456789012:saml-provider/MyProvider",
        RoleArn: "arn:aws:iam::123456789012:role/MyRole",
        SAMLAssertion: "base64-saml-assertion",
        DurationSeconds: 14400, // 4 * 60 * 60
      });
    });

    it("should propagate STS error when assumeRoleWithSAML fails", async () => {
      const stsError = new Error("Access denied");
      mockSend.mockRejectedValue(stsError);

      const error = await login
        ._assumeRoleAsync(
          "test-profile",
          "base64-assertion",
          {
            roleArn: "arn:aws:iam::123456789012:role/TestRole",
            principalArn:
              "arn:aws:iam::123456789012:saml-provider/TestProvider",
          },
          1,
          false,
          "us-east-1",
        )
        .catch((e: unknown) => e);

      expect(error).toBe(stsError);
      expect((error as Error).message).toBe("Access denied");
      expect(awsConfig.setProfileCredentialsAsync).not.toHaveBeenCalled();
    });

    it("should throw CLIError when credentials have missing required fields", async () => {
      mockSend.mockResolvedValue({
        Credentials: {
          AccessKeyId: undefined,
          SecretAccessKey: undefined,
          SessionToken: undefined,
          Expiration: undefined,
        },
      });

      await expect(
        login._assumeRoleAsync(
          "test-profile",
          "base64-assertion",
          {
            roleArn: "arn:aws:iam::123456789012:role/TestRole",
            principalArn:
              "arn:aws:iam::123456789012:saml-provider/TestProvider",
          },
          1,
          false,
          "us-east-1",
        ),
      ).rejects.toThrow("AWS returned incomplete credentials");

      expect(awsConfig.setProfileCredentialsAsync).not.toHaveBeenCalled();
    });

    it("should handle credentials with all fields present", async () => {
      await login._assumeRoleAsync(
        "test-profile",
        "base64-assertion",
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        1,
        false,
        "us-east-1",
      );

      expect(awsConfig.setProfileCredentialsAsync).toHaveBeenCalledWith(
        "test-profile",
        {
          aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
          aws_secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
          aws_session_token: "session-token",
          aws_expiration: "2024-01-01T00:00:00.000Z",
        },
      );
    });
  });

  describe("_performLoginAsync launch arguments", () => {
    const originalPaths = { ...paths };
    const originalEnv = process.env;

    // Store launch args for verification, then throw to exit early
    let capturedLaunchArgs: unknown = null;

    beforeEach(() => {
      vi.clearAllMocks();
      process.env = { ...originalEnv };
      delete process.env.https_proxy;
      capturedLaunchArgs = null;
      // Reset paths
      Object.keys(paths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });

      // Without a bundled browser, launching requires a resolved executable.
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");

      // Mock puppeteer.launch to capture args and throw immediately
      mockPuppeteerLaunch.mockImplementation((args: unknown) => {
        capturedLaunchArgs = args;
        throw new Error("Mock launch error for testing");
      });
    });

    afterEach(() => {
      process.env = originalEnv;
      Object.keys(originalPaths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
      vi.restoreAllMocks();
    });

    it("should include --user-data-dir when rememberMe=true and userDataDir is set", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = "/custom/user/data/dir";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true, // headless
          false, // disableSandbox
          false, // cliProxy
          false, // noPrompt
          "", // defaultUsername
          undefined, // defaultPassword
          false, // enableChromeSeamlessSso
          true, // rememberMe
          false, // noDisableExtensions
          false, // disableGpu
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--user-data-dir=/custom/user/data/dir",
          ]),
        }),
      );
    });

    it("should create directory recursively and use chromium path when rememberMe=true and userDataDir is not set", async () => {
      mockFsMkdir.mockResolvedValue(undefined);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromium = "/default/chromium/path";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(mockFsMkdir).toHaveBeenCalledWith("/default/chromium/path", {
        recursive: true,
      });
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--user-data-dir=/default/chromium/path",
          ]),
        }),
      );
    });

    it("should include --profile-directory when rememberMe=true and profileDir is set", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = "/user/data";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).profileDir = "CustomProfile";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--user-data-dir=/user/data",
            "--profile-directory=CustomProfile",
          ]),
        }),
      );
    });

    it("should use an auto-detected system browser when BROWSER_CHROME_BIN is not set", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = undefined;
      mockDetectSystemChrome.mockResolvedValueOnce(
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      );

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          executablePath:
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        }),
      );
    });

    it("should prefer BROWSER_CHROME_BIN over the auto-detected browser", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = "/custom/chrome";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(mockDetectSystemChrome).not.toHaveBeenCalled();
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({ executablePath: "/custom/chrome" }),
      );
    });

    it("should throw a CLIError when auto-detection is disabled and no BROWSER_CHROME_BIN is set", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = undefined;
      mockIsSystemChromeDetectionDisabled.mockReturnValueOnce(true);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(mockDetectSystemChrome).not.toHaveBeenCalled();
      expect(mockPuppeteerLaunch).not.toHaveBeenCalled();
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toContain(
        "Browser auto-detection is disabled by BROWSER_USE_SYSTEM_CHROME",
      );
      expect((error as CLIError).message).toContain(
        "unset BROWSER_USE_SYSTEM_CHROME",
      );
    });

    it("should throw a CLIError when no browser can be found", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = undefined;
      mockDetectSystemChrome.mockResolvedValueOnce(undefined);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(mockPuppeteerLaunch).not.toHaveBeenCalled();
      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toContain(
        "No Chromium-based browser found",
      );
    });

    it("should propagate a system browser launch failure without retrying", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = undefined;
      mockDetectSystemChrome.mockResolvedValueOnce("/detected/system/chrome");

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
      expect((error as Error).message).toBe("Mock launch error for testing");
    });

    it("should create a temporary profile with certificate auto-select in headless mode", async () => {
      mockFsMkdtemp.mockReturnValueOnce("/tmp/az2aws-chromium-test");
      mockFsReadFile.mockRejectedValueOnce(createEnoentError());

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true, // headless
          false,
          false,
          false,
          "",
          undefined,
          false,
          false, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--user-data-dir=/tmp/az2aws-chromium-test",
          ]),
        }),
      );
      expect(mockFsWriteFile).toHaveBeenCalledWith(
        nodePath.join("/tmp/az2aws-chromium-test", "Default", "Preferences"),
        expect.stringContaining("managed_auto_select_certificate_for_urls"),
      );
      expect(mockFsRm).toHaveBeenCalledWith(
        "/tmp/az2aws-chromium-test",
        expect.objectContaining({ recursive: true, force: true }),
      );
    });

    it("should seed certificate auto-select into the persistent profile in headless mode with rememberMe", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = "/custom/user/data/dir";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).profileDir = undefined;
      mockFsReadFile.mockRejectedValueOnce(createEnoentError());

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true, // headless
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(mockFsMkdtemp).not.toHaveBeenCalled();
      expect(mockFsWriteFile).toHaveBeenCalledWith(
        nodePath.join("/custom/user/data/dir", "Default", "Preferences"),
        expect.stringContaining("managed_auto_select_certificate_for_urls"),
      );
    });

    it("owns a temporary GUI profile without enabling certificate auto-selection", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          false, // headless
          false,
          false,
          false,
          "",
          undefined,
          false,
          false, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(mockFsMkdtemp).toHaveBeenCalledOnce();
      expect(capturedLaunchArgs).toMatchObject({
        args: expect.arrayContaining([
          "--user-data-dir=/tmp/mock-az2aws-chromium",
        ]),
        handleSIGINT: false,
        handleSIGTERM: false,
      });
      expect(mockFsRm).toHaveBeenCalledExactlyOnceWith(
        "/tmp/mock-az2aws-chromium",
        expect.objectContaining({ recursive: true, force: true }),
      );
      expect(mockFsWriteFile).not.toHaveBeenCalled();
    });

    it("should ignore saved profile arguments when incognito=true and rememberMe=true", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = "/user/data";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).profileDir = "CustomProfile";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
          true, // incognito
        );
      } catch {
        // Expected to throw
      }

      expect(mockFsMkdir).not.toHaveBeenCalledWith(
        "/user/data",
        expect.anything(),
      );
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.not.arrayContaining([
            "--user-data-dir=/user/data",
            "--profile-directory=CustomProfile",
          ]),
        }),
      );
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it("should include auth whitelist args when enableChromeSeamlessSso=true", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          true, // enableChromeSeamlessSso
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--auth-server-whitelist=autologon.microsoftazuread-sso.com",
            "--auth-negotiate-delegate-whitelist=autologon.microsoftazuread-sso.com",
          ]),
        }),
      );
    });

    it("should include --disable-gpu when disableGpu=true", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          true, // disableGpu
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining(["--disable-gpu"]),
        }),
      );
    });

    it("should include --proxy-server when https_proxy env is set", async () => {
      process.env.https_proxy = "http://proxy.example.com:8080";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--proxy-server=http://proxy.example.com:8080",
          ]),
        }),
      );
    });

    it("should start GUI proxy login on a blank page without credentials in arguments", async () => {
      process.env.https_proxy = "http://user:secret@proxy.example.com:8080";
      await expect(
        login._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        ),
      ).rejects.toThrow("Mock launch error for testing");
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--app=about:blank",
            "--proxy-server=http://proxy.example.com:8080",
          ]),
        }),
      );
      expect(JSON.stringify(capturedLaunchArgs)).not.toContain("secret");
    });

    it("should include --no-sandbox when disableSandbox=true", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          true, // disableSandbox
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining(["--no-sandbox"]),
        }),
      );
    });

    it("should set ignoreDefaultArgs with --disable-extensions when noDisableExtensions=true", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          true, // noDisableExtensions
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          ignoreDefaultArgs: ["--disable-extensions"],
        }),
      );
    });

    it("should set ignoreDefaultArgs to empty array when noDisableExtensions=false", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false, // noDisableExtensions
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          ignoreDefaultArgs: [],
        }),
      );
    });

    it("should use executablePath when chromeBin is set", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromeBin = "/custom/chrome/bin";

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          executablePath: "/custom/chrome/bin",
        }),
      );
    });

    it("should open the GUI window on a blank page when headless=false", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          false, // headless=false
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining([
            "--app=about:blank",
            "--window-size=425,550",
          ]),
        }),
      );
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.not.arrayContaining(["--app=https://login.example.com"]),
        }),
      );
    });

    it("should omit --app when incognito=true in non-headless mode", async () => {
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          false, // headless=false
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
          true, // incognito
        );
      } catch {
        // Expected to throw
      }

      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.arrayContaining(["--window-size=425,550"]),
        }),
      );
      expect(capturedLaunchArgs).toEqual(
        expect.objectContaining({
          args: expect.not.arrayContaining(["--app=https://login.example.com"]),
        }),
      );
    });

    it("should warn when incognito=true and rememberMe=true", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
          true, // incognito
        );
      } catch {
        // Expected to throw
      }

      expect(warnSpy).toHaveBeenCalledWith(
        "WARNING: Incognito mode overrides 'Stay logged in' and ignores saved Chrome profiles.",
      );
    });
  });

  describe("_performLoginAsync incognito mode", () => {
    const createMockPage = () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let requestHandler: ((req: any) => void) | null = null;
      let resolveRequestInterception: (() => void) | null = null;
      const requestInterceptionReady = new Promise<void>((resolve) => {
        resolveRequestInterception = resolve;
      });

      return {
        setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
        setViewport: vi.fn().mockResolvedValue(undefined),
        on: vi.fn().mockImplementation((event: string, handler: unknown) => {
          if (event === "request") {
            requestHandler = handler as typeof requestHandler;
          }
        }),
        setRequestInterception: vi.fn().mockImplementation(() => {
          if (resolveRequestInterception) resolveRequestInterception();
          return Promise.resolve();
        }),
        goto: vi.fn().mockResolvedValue(undefined),
        waitForNavigation: vi.fn().mockResolvedValue(undefined),
        bringToFront: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
        $: vi.fn().mockResolvedValue(null),
        screenshot: vi.fn().mockResolvedValue(undefined),
        getRequestHandler: () => requestHandler,
        waitForRequestInterception: () => requestInterceptionReady,
      };
    };

    beforeEach(() => {
      vi.clearAllMocks();
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");
      vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should use a new browser context and close default pages when incognito=true", async () => {
      const defaultPage = createMockPage();
      const incognitoPage = createMockPage();
      const mockContext = {
        newPage: vi.fn().mockResolvedValue(incognitoPage),
      };
      const mockBrowser = {
        once: vi.fn(),
        pages: vi.fn().mockResolvedValue([defaultPage]),
        createBrowserContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn().mockResolvedValue(undefined),
      };
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        false, // headless=false
        false,
        false, // cliProxy=false
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
        true, // incognito
      );

      await incognitoPage.waitForRequestInterception();
      await Promise.resolve();

      const requestHandler = incognitoPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=incognitoSaml",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      const result = await promise;
      expect(result).toBe("incognitoSaml");
      expect(mockContext.newPage.mock.invocationCallOrder[0]).toBeLessThan(
        defaultPage.close.mock.invocationCallOrder[0],
      );
      expect(defaultPage.close).toHaveBeenCalledTimes(1);
      expect(mockBrowser.createBrowserContext).toHaveBeenCalledTimes(1);
      expect(mockContext.newPage).toHaveBeenCalledTimes(1);
      expect(incognitoPage.goto).toHaveBeenCalledWith(
        "https://login.example.com",
        { waitUntil: "domcontentloaded" },
      );
      expect(incognitoPage.bringToFront).toHaveBeenCalledTimes(1);
    });

    it("should disable rememberMe automation when incognito=true", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const defaultPage = createMockPage();
      const incognitoPage = createMockPage();
      const selectedElement = {};
      let receivedRememberMe: boolean | undefined;
      const mockContext = {
        newPage: vi.fn().mockResolvedValue(incognitoPage),
      };
      const mockBrowser = {
        once: vi.fn(),
        pages: vi.fn().mockResolvedValue([defaultPage]),
        createBrowserContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn().mockResolvedValue(undefined),
      };
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      incognitoPage.$.mockImplementation((selector: string) =>
        Promise.resolve(
          selector === "#remember-me-check" ? selectedElement : null,
        ),
      );

      const state = {
        name: "incognito remember me check",
        selector: "#remember-me-check",
        async handler(
          _page: unknown,
          _selected: unknown,
          _noPrompt: boolean,
          _defaultUsername: string,
          _defaultPassword: string | undefined,
          rememberMe: boolean,
        ): Promise<void> {
          receivedRememberMe = rememberMe;
          throw new Error("stop test");
        },
      };
      states.unshift(state);

      let error: unknown;
      try {
        error = await login
          ._performLoginAsync(
            "https://login.example.com",
            true,
            false,
            true,
            false,
            "",
            undefined,
            false,
            true,
            false,
            false,
            true,
          )
          .catch((e: unknown) => e);
      } finally {
        states.shift();
      }

      expect((error as Error).message).toBe("stop test");
      expect(receivedRememberMe).toBe(false);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("_performLoginAsync browser profile reset on TargetCloseError", () => {
    const originalPaths = { ...paths };

    // Create a TargetCloseError-like class to simulate puppeteer's error
    class TargetCloseError extends Error {
      override name = "TargetCloseError";
    }

    const createMockPage = () => ({
      setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
      setViewport: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
      setRequestInterception: vi.fn().mockResolvedValue(undefined),
      goto: vi.fn().mockResolvedValue(undefined),
      waitForNavigation: vi.fn().mockResolvedValue(undefined),
      $: vi.fn().mockResolvedValue(null),
      screenshot: vi.fn().mockResolvedValue(undefined),
    });

    const createMockBrowser = (
      mockPage: ReturnType<typeof createMockPage>,
    ) => ({
      once: vi.fn(),
      pages: vi.fn().mockResolvedValue([mockPage]),
      close: vi.fn().mockResolvedValue(undefined),
    });

    beforeEach(() => {
      vi.clearAllMocks();
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      mockFsRm.mockResolvedValue(undefined);
      mockFsMkdir.mockResolvedValue(undefined);
      mockFsReadFile.mockRejectedValue(createEnoentError());
      Object.keys(paths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
    });

    afterEach(() => {
      Object.keys(originalPaths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
      vi.restoreAllMocks();
    });

    it("should reset profile and retry when TargetCloseError occurs with rememberMe=true", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromium = "/mock/chromium/path";

      // First call throws TargetCloseError, second call succeeds
      mockPuppeteerLaunch
        .mockRejectedValueOnce(
          new TargetCloseError(
            "Protocol error (Target.setAutoAttach): Target closed",
          ),
        )
        .mockResolvedValueOnce(mockBrowser);

      // page.$ returns null to trigger unrecognized page timeout
      mockPage.$.mockResolvedValue(null);

      // The function will eventually throw CLIError due to unrecognized page,
      // but the important thing is that it retried the launch
      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true, // cliProxy
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
        );
      } catch {
        // Expected - will throw due to unrecognized page timeout
      }

      // Verify profile was reset
      expect(mockFsRm).toHaveBeenCalledTimes(1);
      expect(mockFsRm).toHaveBeenCalledWith("/mock/chromium/path", {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
      expect(mockFsMkdir).toHaveBeenCalledTimes(3);
      expect(mockFsMkdir).toHaveBeenNthCalledWith(1, "/mock/chromium/path", {
        recursive: true,
      });
      // The second mkdir creates the profile directory holding the
      // Preferences file used for certificate auto-selection.
      expect(mockFsMkdir).toHaveBeenNthCalledWith(
        2,
        nodePath.join("/mock/chromium/path", "Default"),
        { recursive: true },
      );
      expect(mockFsMkdir).toHaveBeenNthCalledWith(3, "/mock/chromium/path", {
        recursive: true,
      });
      expect(mockFsRm.mock.invocationCallOrder[0]).toBeGreaterThan(
        mockFsMkdir.mock.invocationCallOrder[0],
      );
      expect(mockFsMkdir.mock.invocationCallOrder[2]).toBeGreaterThan(
        mockFsRm.mock.invocationCallOrder[0],
      );
      // Verify puppeteer.launch was called twice (initial + retry)
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(2);
      expect(console.warn).toHaveBeenCalledWith(
        "Browser profile appears incompatible. Resetting profile data and retrying...",
      );
    });

    it("should reset a Windows managed profile path and retry on TargetCloseError", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromium = "C:\\Users\\alice\\.aws\\chromium";

      mockPuppeteerLaunch
        .mockRejectedValueOnce(
          new TargetCloseError(
            "Protocol error (Target.setAutoAttach): Target closed",
          ),
        )
        .mockResolvedValueOnce(mockBrowser);

      mockPage.$.mockResolvedValue(null);

      try {
        await login._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true,
          false,
          "",
          undefined,
          false,
          true,
          false,
          false,
        );
      } catch {
        // Expected - will throw due to unrecognized page timeout
      }

      expect(mockFsRm).toHaveBeenCalledTimes(1);
      expect(mockFsRm).toHaveBeenCalledWith(
        "C:\\Users\\alice\\.aws\\chromium",
        {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        },
      );
      expect(mockFsMkdir).toHaveBeenCalledTimes(3);
      expect(mockFsMkdir).toHaveBeenNthCalledWith(
        1,
        "C:\\Users\\alice\\.aws\\chromium",
        {
          recursive: true,
        },
      );
      expect(mockFsMkdir).toHaveBeenNthCalledWith(
        2,
        nodePath.join("C:\\Users\\alice\\.aws\\chromium", "Default"),
        {
          recursive: true,
        },
      );
      expect(mockFsMkdir).toHaveBeenNthCalledWith(
        3,
        "C:\\Users\\alice\\.aws\\chromium",
        {
          recursive: true,
        },
      );
      expect(mockFsRm.mock.invocationCallOrder[0]).toBeGreaterThan(
        mockFsMkdir.mock.invocationCallOrder[0],
      );
      expect(mockFsMkdir.mock.invocationCallOrder[2]).toBeGreaterThan(
        mockFsRm.mock.invocationCallOrder[0],
      );
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(2);
    });

    it("should re-throw TargetCloseError when userDataDir is set to avoid deleting user-provided profile", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = "/custom/user/data";

      const targetCloseError = new TargetCloseError(
        "Protocol error: Target closed",
      );
      mockPuppeteerLaunch.mockRejectedValueOnce(targetCloseError);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true,
          false,
          "",
          undefined,
          false,
          true, // rememberMe
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBe(targetCloseError);
      expect(mockFsRm).not.toHaveBeenCalled();
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
    });

    it("should re-throw TargetCloseError when rememberMe=false", async () => {
      const targetCloseError = new TargetCloseError(
        "Protocol error (Target.setAutoAttach): Target closed",
      );
      mockPuppeteerLaunch.mockRejectedValueOnce(targetCloseError);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false, // rememberMe=false
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBe(targetCloseError);
      expect(mockFsRm).toHaveBeenCalledExactlyOnceWith(
        "/tmp/mock-az2aws-chromium",
        expect.anything(),
      );
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
    });

    it("should re-throw non-TargetCloseError even when rememberMe=true", async () => {
      const otherError = new Error("Some other launch error");
      mockPuppeteerLaunch.mockRejectedValueOnce(otherError);
      mockFsMkdir.mockResolvedValue(undefined);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe=true
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBe(otherError);
      expect(mockFsRm).not.toHaveBeenCalled();
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
    });

    it("should propagate error when retry also fails", async () => {
      const retryError = new Error("Retry also failed");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromium = "/mock/chromium/path";

      mockPuppeteerLaunch
        .mockRejectedValueOnce(
          new TargetCloseError("Protocol error: Target closed"),
        )
        .mockRejectedValueOnce(retryError);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe=true
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBe(retryError);
      expect(mockFsRm).toHaveBeenCalled();
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(2);
    });

    it("should propagate fs.rm failure when Windows lock retries are exhausted", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).userDataDir = undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (paths as any).chromium = "C:\\Users\\alice\\.aws\\chromium";

      mockPuppeteerLaunch.mockRejectedValueOnce(
        new TargetCloseError("Protocol error: Target closed"),
      );
      const ebusy = Object.assign(new Error("EBUSY: resource busy or locked"), {
        code: "EBUSY",
      });
      mockFsRm.mockRejectedValueOnce(ebusy);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          true, // rememberMe=true
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBe(ebusy);
      expect(mockFsRm).toHaveBeenCalledTimes(1);
      // Retry should not have happened because the profile reset failed
      expect(mockPuppeteerLaunch).toHaveBeenCalledTimes(1);
    });
  });

  describe("_performLoginAsync SAML error handling", () => {
    const originalPaths = { ...paths };

    const createMockPage = () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let requestHandler: ((req: any) => void) | null = null;
      let resolveRequestInterception: (() => void) | null = null;
      const requestInterceptionReady = new Promise<void>((resolve) => {
        resolveRequestInterception = resolve;
      });

      return {
        setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
        setViewport: vi.fn().mockResolvedValue(undefined),
        on: vi.fn().mockImplementation((event: string, handler: unknown) => {
          if (event === "request") {
            requestHandler = handler as typeof requestHandler;
          }
        }),
        setRequestInterception: vi.fn().mockImplementation(() => {
          // Signal that request interception is set up and handler is ready
          if (resolveRequestInterception) resolveRequestInterception();
          return Promise.resolve();
        }),
        goto: vi.fn().mockResolvedValue(undefined),
        waitForNavigation: vi.fn().mockResolvedValue(undefined),
        $: vi.fn().mockResolvedValue(null),
        screenshot: vi.fn().mockResolvedValue(undefined),
        getRequestHandler: () => requestHandler,
        waitForRequestInterception: () => requestInterceptionReady,
      };
    };

    const createMockBrowser = (
      mockPage: ReturnType<typeof createMockPage>,
    ) => ({
      once: vi.fn(),
      pages: vi.fn().mockResolvedValue([mockPage]),
      close: vi.fn().mockResolvedValue(undefined),
    });

    beforeEach(() => {
      vi.clearAllMocks();
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");
      vi.spyOn(console, "log").mockImplementation(() => {});
      Object.keys(paths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
    });

    afterEach(() => {
      Object.keys(originalPaths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
      vi.restoreAllMocks();
    });

    it.each(["close", "disconnected"])(
      "cleans up an unfinished GUI sign-in on %s",
      async (event) => {
        const page = createMockPage();
        const browser = createMockBrowser(page);
        mockPuppeteerLaunch.mockResolvedValue(browser);
        const result = login._performLoginAsync(
          "https://login.example.com",
          false,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        );
        await page.waitForRequestInterception();
        const listeners =
          event === "close" ? page.on.mock.calls : browser.once.mock.calls;
        const onClose = listeners.find(
          ([name]) => name === event,
        )?.[1] as () => void;
        onClose();
        await expect(result).rejects.toThrow(
          "Browser closed before sign-in completed.",
        );
        expect(browser.close).toHaveBeenCalledOnce();
        expect(mockFsRm).toHaveBeenCalledExactlyOnceWith(
          "/tmp/mock-az2aws-chromium",
          expect.objectContaining({ recursive: true, force: true }),
        );
      },
    );

    it("should throw error when SAMLResponse is not found in postData", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false, // cliProxy=false, so it waits for samlResponsePromise
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      // Wait for the request handler to be set up
      await mockPage.waitForRequestInterception();

      // Simulate a request to SAML endpoint with empty SAMLResponse
      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "OtherData=value", // No SAMLResponse
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await expect(promise).rejects.toThrow("SAML response not found");
    });

    it("should throw error when SAMLResponse is an array", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        // SAMLResponse appearing multiple times creates an array
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=value1&SAMLResponse=value2",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await expect(promise).rejects.toThrow("SAML can't be an array");
    });

    it("should throw error when postData is undefined", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => undefined,
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await expect(promise).rejects.toThrow("SAML response not found");
    });

    it("should close browser when SAML response is received successfully", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      // Simulate a valid SAML response
      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=validBase64EncodedSaml",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      const result = await promise;
      expect(result).toBe("validBase64EncodedSaml");
      // Browser is closed by SAML request handler when response is received
      expect(mockBrowser.close).toHaveBeenCalled();
    });

    it("should wait for browser shutdown before completing the login", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      let finishClose!: () => void;
      let startedClose!: () => void;
      const closing = new Promise<void>((resolve) => {
        startedClose = resolve;
      });
      mockBrowser.close.mockImplementation(() => {
        startedClose();
        return new Promise<void>((resolve) => {
          finishClose = resolve;
        });
      });
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      let completed = false;
      const result = login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          false,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .then((value) => {
          completed = true;
          return value;
        });
      await mockPage.waitForRequestInterception();
      mockPage.getRequestHandler()!({
        url: () => "https://signin.aws.amazon.com/saml",
        postData: () => "SAMLResponse=dummy",
        respond: vi.fn().mockResolvedValue(undefined),
      });
      await closing;
      await Promise.resolve();
      expect(completed).toBe(false);
      finishClose();
      await expect(result).resolves.toBe("dummy");
      expect(mockBrowser.close).toHaveBeenCalledTimes(1);
    });

    it("should tolerate rejected respond promise when SAML response is received", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=validBase64EncodedSaml",
          respond: vi.fn().mockRejectedValue(new Error("request closed")),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await Promise.resolve();

      const result = await promise;
      expect(result).toBe("validBase64EncodedSaml");
      expect(mockBrowser.close).toHaveBeenCalled();
    });

    it("should close browser when puppeteer launch succeeds but SAML response is missing", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => undefined,
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await expect(promise).rejects.toThrow("SAML response not found");
      expect(mockBrowser.close).toHaveBeenCalled();
    });
  });

  describe("_performLoginAsync cliProxy state handling", () => {
    const originalPaths = { ...paths };

    const createMockPage = () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let requestHandler: ((req: any) => void) | null = null;
      let resolveRequestInterception: (() => void) | null = null;
      const requestInterceptionReady = new Promise<void>((resolve) => {
        resolveRequestInterception = resolve;
      });

      return {
        setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
        setViewport: vi.fn().mockResolvedValue(undefined),
        on: vi.fn().mockImplementation((event: string, handler: unknown) => {
          if (event === "request") {
            requestHandler = handler as typeof requestHandler;
          }
        }),
        setRequestInterception: vi.fn().mockImplementation(() => {
          if (resolveRequestInterception) resolveRequestInterception();
          return Promise.resolve();
        }),
        goto: vi.fn().mockResolvedValue(undefined),
        waitForNavigation: vi.fn().mockResolvedValue(undefined),
        $: vi.fn().mockResolvedValue(null),
        focus: vi.fn().mockResolvedValue(undefined),
        $eval: vi.fn().mockResolvedValue(undefined),
        keyboard: {
          press: vi.fn().mockResolvedValue(undefined),
          type: vi.fn().mockResolvedValue(undefined),
        },
        click: vi.fn().mockResolvedValue(undefined),
        screenshot: vi.fn().mockResolvedValue(undefined),
        getRequestHandler: () => requestHandler,
        waitForRequestInterception: () => requestInterceptionReady,
      };
    };

    const createMockBrowser = (
      mockPage: ReturnType<typeof createMockPage>,
    ) => ({
      once: vi.fn(),
      pages: vi.fn().mockResolvedValue([mockPage]),
      close: vi.fn().mockResolvedValue(undefined),
    });

    beforeEach(() => {
      vi.clearAllMocks();
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");
      Object.keys(paths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      Object.keys(originalPaths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
    });

    it.each([
      "username input",
      "account selection",
      "password input",
      "TFA code input",
    ])(
      "routes the %s prompt to stderr while holding the saved browser lock",
      async (name) => {
        const page = {
          ...createMockPage(),
          evaluate: vi.fn().mockResolvedValue("Account"),
        };
        mockPuppeteerLaunch.mockResolvedValue(createMockBrowser(page));
        const state = states.find((state) => state.name === name);
        if (!state) throw new Error(`Missing login state: ${name}`);
        const selectors = [state.selector, "#aadTileTitle", "#msaTileTitle"];
        page.$.mockImplementation(async (selector: string) =>
          selectors.includes(selector) ? {} : null,
        );
        vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
          azure_tenant_id: "tenant",
          azure_app_id_uri: "app",
          azure_default_username: "",
          azure_default_role_arn: "",
          azure_default_duration_hours: "1",
          azure_default_remember_me: true,
          region: "us-east-1",
        });
        const stop = new Error("Reached the interactive prompt");
        const prompt = vi.fn().mockRejectedValue(stop);
        vi.mocked(inquirer.createPromptModule).mockReturnValueOnce(
          prompt as unknown as typeof inquirer.prompt,
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(login.listRolesAsync("dev", "cli")).rejects.toBe(stop);
        expect(inquirer.createPromptModule).toHaveBeenCalledWith({
          output: process.stderr,
        });
        expect(prompt).toHaveBeenCalledOnce();
        expect(inquirer.prompt).not.toHaveBeenCalled();
        expect(withFileLock).toHaveBeenCalledOnce();
      },
    );

    it.each([true, false])(
      "should not capture a screenshot by default (headless=%s)",
      async (headless) => {
        const mockPage = createMockPage();
        const mockBrowser = createMockBrowser(mockPage);
        mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

        // page.$ always returns null (no state recognized)
        mockPage.$.mockResolvedValue(null);

        const error = await login
          ._performLoginAsync(
            "https://login.example.com",
            headless,
            false,
            true, // cliProxy=true
            false,
            "",
            undefined,
            false,
            false,
            false,
            false,
          )
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CLIError);
        expect((error as CLIError).message).toContain(
          "Unable to recognize page state!",
        );
        expect(mockPage.screenshot).not.toHaveBeenCalled();
        expect(saveErrorScreenshotAsync).not.toHaveBeenCalled();
        expect((error as CLIError).message).toContain("--screenshot-on-error");
      },
    );

    it.each([
      {
        allowed: true,
        failure: false,
        message: "Screenshot saved to chosen.png",
      },
      { allowed: false, failure: false, message: "capture is disabled" },
      { allowed: true, failure: true, message: "Could not save screenshot" },
    ])(
      "handles explicit screenshot capture: %j",
      async ({ allowed, failure, message }) => {
        const mockPage = createMockPage();
        const mockBrowser = createMockBrowser(mockPage);
        mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
        const saveScreenshot = vi.mocked(saveErrorScreenshotAsync);
        saveScreenshot.mockResolvedValue(undefined);
        if (failure) saveScreenshot.mockRejectedValueOnce(new Error("EEXIST"));

        const error = await login
          ._performLoginAsync(
            "https://login.example.com",
            true,
            false,
            true,
            false,
            "",
            undefined,
            false,
            false,
            false,
            false,
            false,
            allowed,
            { screenshotOnError: "chosen.png" },
          )
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CLIError);
        expect((error as CLIError).message).toContain(
          "Unable to recognize page state!",
        );
        expect((error as CLIError).message).toContain(message);
        if (allowed)
          expect(saveScreenshot).toHaveBeenCalledWith(mockPage, "chosen.png");
        else expect(saveScreenshot).not.toHaveBeenCalled();
        expect(mockPage.screenshot).not.toHaveBeenCalled();
        expect(mockBrowser.close).toHaveBeenCalled();
      },
    );

    it("should suggest gui mode when cli login stalls after password input", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      let hasFoundPasswordInput = false;
      mockPage.$.mockImplementation((selector: string) => {
        if (
          !hasFoundPasswordInput &&
          selector.includes('input[name="Password"]')
        ) {
          hasFoundPasswordInput = true;
          return Promise.resolve({} as never);
        }

        return Promise.resolve(null);
      });
      vi.spyOn(Date, "now")
        .mockReturnValueOnce(0)
        .mockReturnValue(16 * 1000);
      const consoleLogSpy = vi
        .spyOn(console, "log")
        .mockImplementation(() => {});

      await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch(() => undefined);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        "Login is taking longer than expected. If a browser prompt such as certificate selection is waiting for input, stop this run and retry with --mode=gui.",
      );
    });

    it("should not suggest gui mode before password input", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      mockPage.$.mockResolvedValue(null);
      vi.spyOn(Date, "now").mockReturnValue(16 * 1000);
      const consoleLogSpy = vi
        .spyOn(console, "log")
        .mockImplementation(() => {});

      await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch(() => undefined);

      expect(consoleLogSpy).not.toHaveBeenCalledWith(
        "Login is taking longer than expected. If a browser prompt such as certificate selection is waiting for input, stop this run and retry with --mode=gui.",
      );
    });

    it("should avoid screenshots in shared environments when unrecognized page persists", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      mockPage.$.mockResolvedValue(null);

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true,
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toContain(
        "Unable to recognize page state!",
      );
      // Capture is suppressed in CI, so do not suggest an option that has no effect.
      expect((error as CLIError).message).not.toContain(
        "--screenshot-on-error",
      );
      expect(mockPage.screenshot).not.toHaveBeenCalled();
      expect(saveErrorScreenshotAsync).not.toHaveBeenCalled();
    });

    it("should continue loop when page.$ throws an error", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      // First few calls throw error, subsequent calls return null
      let callCount = 0;
      mockPage.$.mockImplementation(() => {
        callCount++;
        if (callCount <= 3) {
          return Promise.reject(new Error("Page not ready"));
        }
        return Promise.resolve(null);
      });

      const error = await login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true, // cliProxy=true
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toContain(
        "Unable to recognize page state!",
      );
      // Verify page.$ was called multiple times (loop continued after errors)
      expect(mockPage.$.mock.calls.length).toBeGreaterThan(3);
    });

    it("should call req.continue() for non-SAML requests", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      mockPage.$.mockResolvedValue(null);

      const continueMock = vi.fn().mockResolvedValue(undefined);

      // Start the login process
      const promise = login
        ._performLoginAsync(
          "https://login.example.com",
          true,
          false,
          true, // cliProxy=true
          false,
          "",
          undefined,
          false,
          false,
          false,
          false,
        )
        .catch((e: unknown) => e);

      await mockPage.waitForRequestInterception();

      // Simulate a non-SAML request
      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://login.microsoftonline.com/common/oauth2",
          postData: () => undefined,
          respond: vi.fn().mockResolvedValue(undefined),
          continue: continueMock,
        });
      }

      // Wait for the test to complete (will timeout due to unrecognized state)
      await promise;

      // Verify req.continue() was called for non-SAML request
      expect(continueMock).toHaveBeenCalled();
    });
  });

  describe("_performLoginAsync request interception", () => {
    const originalPaths = { ...paths };

    const createMockPage = () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let requestHandler: ((req: any) => void) | null = null;
      let resolveRequestInterception: (() => void) | null = null;
      const requestInterceptionReady = new Promise<void>((resolve) => {
        resolveRequestInterception = resolve;
      });

      return {
        setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
        setViewport: vi.fn().mockResolvedValue(undefined),
        on: vi.fn().mockImplementation((event: string, handler: unknown) => {
          if (event === "request") {
            requestHandler = handler as typeof requestHandler;
          }
        }),
        setRequestInterception: vi.fn().mockImplementation(() => {
          if (resolveRequestInterception) resolveRequestInterception();
          return Promise.resolve();
        }),
        goto: vi.fn().mockResolvedValue(undefined),
        waitForNavigation: vi.fn().mockResolvedValue(undefined),
        $: vi.fn().mockResolvedValue(null),
        screenshot: vi.fn().mockResolvedValue(undefined),
        getRequestHandler: () => requestHandler,
        waitForRequestInterception: () => requestInterceptionReady,
      };
    };

    const createMockBrowser = (
      mockPage: ReturnType<typeof createMockPage>,
    ) => ({
      once: vi.fn(),
      pages: vi.fn().mockResolvedValue([mockPage]),
      close: vi.fn().mockResolvedValue(undefined),
    });

    beforeEach(() => {
      vi.clearAllMocks();
      mockDetectSystemChrome.mockResolvedValue("/fake/system-chrome");
      vi.spyOn(console, "log").mockImplementation(() => {});
      Object.keys(paths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
    });

    afterEach(() => {
      Object.keys(originalPaths).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (paths as any)[key] = (originalPaths as any)[key];
      });
      vi.restoreAllMocks();
    });

    it("should call req.continue() for multiple non-SAML requests before SAML response", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const continueMocks = [
        vi.fn().mockResolvedValue(undefined),
        vi.fn().mockResolvedValue(undefined),
        vi.fn().mockResolvedValue(undefined),
      ];

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false, // cliProxy=false
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        // Simulate multiple non-SAML requests
        requestHandler({
          url: () => "https://login.microsoftonline.com/common/oauth2",
          postData: () => undefined,
          respond: vi.fn(),
          continue: continueMocks[0],
        });
        requestHandler({
          url: () => "https://aadcdn.msftauth.net/shared/1.0/content/js",
          postData: () => undefined,
          respond: vi.fn(),
          continue: continueMocks[1],
        });
        requestHandler({
          url: () => "https://login.microsoftonline.com/common/oauth2/token",
          postData: () => undefined,
          respond: vi.fn(),
          continue: continueMocks[2],
        });

        // Finally send a valid SAML response
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=validSamlResponse",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn(),
        });
      }

      const result = await promise;
      expect(result).toBe("validSamlResponse");

      // All non-SAML requests should have called continue()
      expect(continueMocks[0]).toHaveBeenCalled();
      expect(continueMocks[1]).toHaveBeenCalled();
      expect(continueMocks[2]).toHaveBeenCalled();
    });

    it("should warn once when certificate-based authentication is detected", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});

      const certContinue = vi.fn().mockResolvedValue(undefined);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true, // headless
        false,
        false, // cliProxy=false
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () =>
            "https://certauth.login.microsoftonline.com/tenant-id/certauth",
          postData: () => undefined,
          respond: vi.fn(),
          continue: certContinue,
        });
        requestHandler({
          url: () => "https://device.login.microsoftonline.com/probe",
          postData: () => undefined,
          respond: vi.fn(),
          continue: vi.fn().mockResolvedValue(undefined),
        });
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=validSamlResponse",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn(),
        });
      }

      const result = await promise;
      expect(result).toBe("validSamlResponse");

      const certificateWarnings = consoleWarnSpy.mock.calls.filter(
        ([message]) =>
          String(message).includes("Certificate-based authentication detected"),
      );
      expect(certificateWarnings).toHaveLength(1);
      expect(String(certificateWarnings[0][0])).toContain("--mode debug");
      // The certificate auth request itself must still be continued.
      expect(certContinue).toHaveBeenCalled();
    });

    it("should tolerate rejected continue promise before a later SAML response", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const continueMock = vi
        .fn()
        .mockRejectedValue(new Error("request already handled"));

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://login.microsoftonline.com/common/oauth2",
          postData: () => undefined,
          respond: vi.fn().mockResolvedValue(undefined),
          continue: continueMock,
        });
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=validSamlResponse",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn().mockResolvedValue(undefined),
        });
      }

      await Promise.resolve();

      const result = await promise;
      expect(result).toBe("validSamlResponse");
      expect(continueMock).toHaveBeenCalled();
    });

    it("should handle GovCloud SAML endpoint correctly", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.amazonaws-us-gov.com/saml",
          postData: () => "SAMLResponse=govCloudSaml",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn(),
        });
      }

      const result = await promise;
      expect(result).toBe("govCloudSaml");
    });

    it("should handle China region SAML endpoint correctly", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        true,
        false,
        false,
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.amazonaws.cn/saml",
          postData: () => "SAMLResponse=chinaSaml",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn(),
        });
      }

      const result = await promise;
      expect(result).toBe("chinaSaml");
    });

    it("should navigate to the login page only after request interception is enabled in GUI mode", async () => {
      const mockPage = createMockPage();
      const mockBrowser = createMockBrowser(mockPage);
      mockPuppeteerLaunch.mockResolvedValue(mockBrowser);

      const promise = login._performLoginAsync(
        "https://login.example.com",
        false, // headless=false
        false,
        false, // cliProxy=false: GUI mode
        false,
        "",
        undefined,
        false,
        false,
        false,
        false,
      );

      await mockPage.waitForRequestInterception();

      // A remembered Entra ID session posts the SAML response as soon as the page loads.
      const requestHandler = mockPage.getRequestHandler();
      if (requestHandler) {
        requestHandler({
          url: () => "https://signin.aws.amazon.com/saml",
          postData: () => "SAMLResponse=guiSaml",
          respond: vi.fn().mockResolvedValue(undefined),
          continue: vi.fn(),
        });
      }

      const result = await promise;
      expect(result).toBe("guiSaml");
      expect(mockPuppeteerLaunch).toHaveBeenCalledWith(
        expect.objectContaining({
          args: expect.arrayContaining(["--app=about:blank"]),
        }),
      );
      expect(mockPage.goto).toHaveBeenCalledWith("https://login.example.com", {
        waitUntil: "domcontentloaded",
      });
      expect(
        mockPage.setRequestInterception.mock.invocationCallOrder[0],
      ).toBeLessThan(mockPage.goto.mock.invocationCallOrder[0]);
      expect(mockPage.waitForNavigation).not.toHaveBeenCalled();
    });
  });

  describe("loginAsync error propagation", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should propagate error when _performLoginAsync fails", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });

      const loginError = new Error("Browser launch failed");
      vi.spyOn(login, "_performLoginAsync").mockRejectedValue(loginError);

      const error = await login
        .loginAsync("default", "cli", true, true, false, false, false, false)
        .catch((e: unknown) => e);

      expect(error).toBe(loginError);
      expect((error as Error).message).toBe("Browser launch failed");
    });

    it("should propagate error when _assumeRoleAsync fails", async () => {
      vi.mocked(awsConfig.getProfileConfigAsync).mockResolvedValue({
        azure_tenant_id: "tenant",
        azure_app_id_uri: "app",
        azure_default_username: "user",
        azure_default_role_arn: "role",
        azure_default_duration_hours: "1",
        azure_default_remember_me: false,
        region: "us-east-1",
      });

      vi.spyOn(login, "_performLoginAsync").mockResolvedValue("saml");
      vi.spyOn(login, "_parseRolesFromSamlResponse").mockReturnValue([
        {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
      ]);
      vi.spyOn(login, "_askUserForRoleAndDurationAsync").mockResolvedValue({
        role: {
          roleArn: "arn:aws:iam::123456789012:role/TestRole",
          principalArn: "arn:aws:iam::123456789012:saml-provider/TestProvider",
        },
        durationHours: 1,
      });

      const assumeRoleError = new Error("STS assume role failed");
      vi.spyOn(login, "_assumeRoleAsync").mockRejectedValue(assumeRoleError);

      const error = await login
        .loginAsync("default", "cli", true, true, false, false, false, false)
        .catch((e: unknown) => e);

      expect(error).toBe(assumeRoleError);
      expect((error as Error).message).toBe("STS assume role failed");
    });
  });
});

describe("isCertificateAuthRequest", () => {
  it("should detect the Entra certificate authentication host", () => {
    expect(
      isCertificateAuthRequest(
        "https://certauth.login.microsoftonline.com/tenant-id/certauth",
      ),
    ).toBe(true);
  });

  it("should detect tenant-prefixed certificate authentication hosts", () => {
    expect(
      isCertificateAuthRequest(
        "https://t1234.certauth.login.microsoftonline.com/tenant-id/certauth",
      ),
    ).toBe(true);
  });

  it("should detect the device certificate authentication host", () => {
    expect(
      isCertificateAuthRequest(
        "https://device.login.microsoftonline.com/some/path",
      ),
    ).toBe(true);
  });

  it("should not match the regular login host", () => {
    expect(
      isCertificateAuthRequest(
        "https://login.microsoftonline.com/common/oauth2",
      ),
    ).toBe(false);
  });

  it("should not match lookalike hosts or paths", () => {
    expect(
      isCertificateAuthRequest(
        "https://evil.example.com/certauth.login.microsoftonline.com",
      ),
    ).toBe(false);
    expect(
      isCertificateAuthRequest(
        "https://xcertauth.login.microsoftonline.com/certauth",
      ),
    ).toBe(false);
  });

  it("should return false for invalid URLs", () => {
    expect(isCertificateAuthRequest("not a url")).toBe(false);
  });
});

describe("configureAutomaticCertificateSelectionAsync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFsMkdir.mockResolvedValue(undefined);
    mockFsWriteFile.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const readWrittenPreferences = () => {
    const [writtenPath, writtenContent] = mockFsWriteFile.mock.calls[0] as [
      string,
      string,
    ];
    return { writtenPath, preferences: JSON.parse(writtenContent) };
  };

  it("should seed the auto-select preference when the preferences file is missing", async () => {
    mockFsReadFile.mockRejectedValue(createEnoentError());

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      true,
    );

    expect(mockFsMkdir).toHaveBeenCalledWith(
      nodePath.join("/data/dir", "Default"),
      {
        recursive: true,
      },
    );
    const { writtenPath, preferences } = readWrittenPreferences();
    expect(writtenPath).toBe(
      nodePath.join("/data/dir", "Default", "Preferences"),
    );
    expect(
      preferences.profile.managed_auto_select_certificate_for_urls,
    ).toEqual([
      JSON.stringify({
        pattern: "https://[*.]microsoftonline.com",
        filter: {},
      }),
    ]);
  });

  it("should preserve existing preferences when seeding", async () => {
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: { exit_type: "Normal" },
        other_setting: 42,
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "CustomProfile",
      true,
    );

    const { writtenPath, preferences } = readWrittenPreferences();
    expect(writtenPath).toBe(
      nodePath.join("/data/dir", "CustomProfile", "Preferences"),
    );
    expect(preferences.profile.exit_type).toBe("Normal");
    expect(preferences.other_setting).toBe(42);
    expect(
      preferences.profile.managed_auto_select_certificate_for_urls,
    ).toBeDefined();
  });

  it("should remove a previously seeded preference when disabling", async () => {
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: {
          exit_type: "Normal",
          managed_auto_select_certificate_for_urls: [
            JSON.stringify({
              pattern: "https://[*.]microsoftonline.com",
              filter: {},
            }),
          ],
        },
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      false,
    );

    const { preferences } = readWrittenPreferences();
    expect(
      preferences.profile.managed_auto_select_certificate_for_urls,
    ).toBeUndefined();
    expect(preferences.profile.exit_type).toBe("Normal");
  });

  it("should not write when disabling and no preference was seeded", async () => {
    mockFsReadFile.mockResolvedValue(JSON.stringify({ profile: {} }));

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      false,
    );

    expect(mockFsWriteFile).not.toHaveBeenCalled();
  });

  it("should not remove a user-managed value it did not seed", async () => {
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: {
          managed_auto_select_certificate_for_urls: [
            JSON.stringify({ pattern: "https://example.com", filter: {} }),
          ],
        },
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      false,
    );

    expect(mockFsWriteFile).not.toHaveBeenCalled();
  });

  it("should append to existing user-managed entries instead of replacing them", async () => {
    const userEntry = JSON.stringify({
      pattern: "https://example.com",
      filter: {},
    });
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: { managed_auto_select_certificate_for_urls: [userEntry] },
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      true,
    );

    const { preferences } = readWrittenPreferences();
    expect(
      preferences.profile.managed_auto_select_certificate_for_urls,
    ).toEqual([
      userEntry,
      JSON.stringify({
        pattern: "https://[*.]microsoftonline.com",
        filter: {},
      }),
    ]);
  });

  it("should not rewrite the preferences file when already seeded", async () => {
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: {
          managed_auto_select_certificate_for_urls: [
            JSON.stringify({
              pattern: "https://[*.]microsoftonline.com",
              filter: {},
            }),
          ],
        },
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      true,
    );

    expect(mockFsWriteFile).not.toHaveBeenCalled();
  });

  it("should keep user-managed entries when removing the seeded entry", async () => {
    const userEntry = JSON.stringify({
      pattern: "https://example.com",
      filter: {},
    });
    mockFsReadFile.mockResolvedValue(
      JSON.stringify({
        profile: {
          managed_auto_select_certificate_for_urls: [
            userEntry,
            JSON.stringify({
              pattern: "https://[*.]microsoftonline.com",
              filter: {},
            }),
          ],
        },
      }),
    );

    await configureAutomaticCertificateSelectionAsync(
      "/data/dir",
      "Default",
      false,
    );

    const { preferences } = readWrittenPreferences();
    expect(
      preferences.profile.managed_auto_select_certificate_for_urls,
    ).toEqual([userEntry]);
  });

  it("should fail without writing when the preferences file is unreadable", async () => {
    mockFsReadFile.mockRejectedValue(
      Object.assign(new Error("EACCES"), { code: "EACCES" }),
    );

    await expect(
      configureAutomaticCertificateSelectionAsync("/data/dir", "Default", true),
    ).rejects.toThrow("EACCES");
    expect(mockFsWriteFile).not.toHaveBeenCalled();
  });

  it("should fail without writing when the preferences file is corrupted", async () => {
    mockFsReadFile.mockResolvedValue("{not valid json");

    await expect(
      configureAutomaticCertificateSelectionAsync("/data/dir", "Default", true),
    ).rejects.toThrow();
    expect(mockFsWriteFile).not.toHaveBeenCalled();
  });
});
