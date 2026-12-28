import { setTimeout } from "node:timers/promises";
import { mkdtempSync, rmSync } from "node:fs";
import crypto from "node:crypto";
import inquirer, { type DistinctQuestion } from "inquirer";
import zlib from "zlib";
import { STS, STSClientConfig } from "@aws-sdk/client-sts";
import puppeteer from "./puppeteer";
import type {
  Browser,
  BrowserContext,
  HTTPRequest,
  Page,
} from "puppeteer-core";
import querystring from "querystring";
import _debug from "debug";
import { CLIError } from "./CLIError";
import {
  authenticateBrowserProxyAsync,
  parseBrowserProxy,
} from "./browserProxy";
import { awsConfig, ProfileConfig, ProfileCredentials } from "./awsConfig";
import { credentialCache } from "./credentialCache";
import { isAz2awsCredentialProcess } from "./credentialProcess";
import { normalizeProfileAliases } from "./profileAliases";
import { paths } from "./paths";
import { withFileLock } from "./fileLock";
import { saveErrorScreenshotAsync } from "./errorScreenshot";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { Agent } from "https";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { states } from "./loginStates";
import {
  parseSessionDurationHours,
  sessionDurationHoursValidationMessage,
  validateSessionDurationHours,
} from "./sessionDuration";
import {
  formatDebugErrorMessage,
  redactUrlForLogs,
  shouldAllowSensitiveOutput,
} from "./sensitiveOutput";
import {
  detectSystemChromeAsync,
  isSystemChromeDetectionDisabled,
} from "./systemChrome";

const debug = _debug("az2aws");

const WIDTH = 425;
const HEIGHT = 550;
const DELAY_ON_UNRECOGNIZED_PAGE = 1000;
const GUI_FALLBACK_HINT_DELAY = 15 * 1000;
const MAX_UNRECOGNIZED_PAGE_DELAY = 30 * 1000;
const LOGIN_LOCK_TIMEOUT_MS = 10 * 60_000;

const temporaryProfiles = new Set<string>();
const removalOptions = {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 100,
};

export function removeTemporaryBrowserProfilesSync(): void {
  for (const directory of temporaryProfiles) {
    try {
      rmSync(directory, removalOptions);
    } catch (error) {
      debug(
        `Failed to remove temporary browser profile: ${formatDebugErrorMessage(error)}`,
      );
    }
  }
}

// source: https://docs.microsoft.com/en-us/azure/active-directory/hybrid/how-to-connect-sso-quick-start#google-chrome-all-platforms
const AZURE_AD_SSO = "autologon.microsoftazuread-sso.com";
const AWS_SAML_ENDPOINT = "https://signin.aws.amazon.com/saml";
const AWS_CN_SAML_ENDPOINT = "https://signin.amazonaws.cn/saml";
const AWS_GOV_SAML_ENDPOINT = "https://signin.amazonaws-us-gov.com/saml";
const REDACTED = "[redacted]";

const ROLE_ATTRIBUTE_NAME = "https://aws.amazon.com/SAML/Attributes/Role";

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const XML_ESCAPES = new Map(
  Object.entries(XML_ENTITIES).map(([name, char]) => [char, `&${name};`]),
);

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ESCAPES.get(char)!);
}

function isValidXmlCodePoint(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g,
    (match, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        return isValidXmlCodePoint(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        return isValidXmlCodePoint(code) ? String.fromCodePoint(code) : match;
      }
      return XML_ENTITIES[entity] ?? match;
    },
  );
}

function findXmlTagEnd(xml: string, startIndex: number): number | undefined {
  let quote: '"' | "'" | undefined;
  for (let index = startIndex + 1; index < xml.length; index += 1) {
    const character = xml[index];
    if (quote) {
      if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return undefined;
}

interface XmlStartTag {
  attributes: Map<string, string>;
  localName: string;
  qualifiedName: string;
  selfClosing: boolean;
}

function parseXmlStartTag(rawTag: string): XmlStartTag | undefined {
  let content = rawTag.trim();
  const selfClosing = content.endsWith("/");
  if (selfClosing) {
    content = content.slice(0, -1).trimEnd();
  }

  let index = 0;
  while (index < content.length && !/\s/.test(content[index])) {
    index += 1;
  }
  const qualifiedName = content.slice(0, index);
  if (!qualifiedName || /[<>=]/.test(qualifiedName)) {
    return undefined;
  }

  const attributes = new Map<string, string>();
  while (index < content.length) {
    while (index < content.length && /\s/.test(content[index])) {
      index += 1;
    }
    if (index >= content.length) {
      break;
    }

    const nameStart = index;
    while (index < content.length && !/[\s=]/.test(content[index])) {
      index += 1;
    }
    const name = content.slice(nameStart, index);
    while (index < content.length && /\s/.test(content[index])) {
      index += 1;
    }
    if (!name || content[index] !== "=") {
      return undefined;
    }
    index += 1;
    while (index < content.length && /\s/.test(content[index])) {
      index += 1;
    }

    const quote = content[index];
    if (quote !== '"' && quote !== "'") {
      return undefined;
    }
    index += 1;
    const valueStart = index;
    while (index < content.length && content[index] !== quote) {
      index += 1;
    }
    if (index >= content.length || attributes.has(name)) {
      return undefined;
    }
    attributes.set(name, decodeXmlEntities(content.slice(valueStart, index)));
    index += 1;
  }

  const qualifiedNameParts = qualifiedName.split(":");
  return {
    attributes,
    localName: qualifiedNameParts[qualifiedNameParts.length - 1],
    qualifiedName,
    selfClosing,
  };
}

/**
 * Extract the text of every AttributeValue inside Role attributes of a SAML
 * assertion. The scanner tracks quotes while locating tag boundaries and
 * parses complete attribute assignments, avoiding false tags or Name fields
 * embedded inside other quoted attribute values.
 */
export function extractRoleAttributeValues(samlText: string): string[] {
  interface ElementFrame {
    capturedText?: string;
    isRoleAttribute: boolean;
    localName: string;
    qualifiedName: string;
  }

  const values: string[] = [];
  const stack: ElementFrame[] = [];

  const appendCapturedText = (text: string, decodeEntities: boolean): void => {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      if (stack[index].capturedText !== undefined) {
        stack[index].capturedText += decodeEntities
          ? decodeXmlEntities(text)
          : text;
        return;
      }
    }
  };

  let index = 0;
  while (index < samlText.length) {
    const tagStart = samlText.indexOf("<", index);
    if (tagStart === -1) {
      appendCapturedText(samlText.slice(index), true);
      break;
    }
    appendCapturedText(samlText.slice(index, tagStart), true);

    if (samlText.startsWith("<!--", tagStart)) {
      const end = samlText.indexOf("-->", tagStart + 4);
      if (end === -1) return [];
      index = end + 3;
      continue;
    }
    if (samlText.startsWith("<![CDATA[", tagStart)) {
      const end = samlText.indexOf("]]>", tagStart + 9);
      if (end === -1) return [];
      appendCapturedText(samlText.slice(tagStart + 9, end), false);
      index = end + 3;
      continue;
    }
    if (samlText.startsWith("<?", tagStart)) {
      const end = samlText.indexOf("?>", tagStart + 2);
      if (end === -1) return [];
      index = end + 2;
      continue;
    }
    if (samlText.startsWith("<!", tagStart)) {
      // SAML assertions do not require document type declarations. Reject
      // other declarations instead of interpreting embedded fake elements.
      return [];
    }

    const tagEnd = findXmlTagEnd(samlText, tagStart);
    if (tagEnd === undefined) return [];
    const rawTag = samlText.slice(tagStart + 1, tagEnd).trim();

    if (rawTag.startsWith("/")) {
      const qualifiedName = rawTag.slice(1).trim();
      const frame = stack.pop();
      if (!frame || frame.qualifiedName !== qualifiedName) {
        return [];
      }
      if (frame.capturedText !== undefined) {
        values.push(frame.capturedText);
      }
      index = tagEnd + 1;
      continue;
    }

    const tag = parseXmlStartTag(rawTag);
    if (!tag) return [];
    let enclosingAttribute: ElementFrame | undefined;
    for (let frameIndex = stack.length - 1; frameIndex >= 0; frameIndex -= 1) {
      if (stack[frameIndex].localName === "Attribute") {
        enclosingAttribute = stack[frameIndex];
        break;
      }
    }
    const frame: ElementFrame = {
      isRoleAttribute:
        tag.localName === "Attribute" &&
        tag.attributes.get("Name") === ROLE_ATTRIBUTE_NAME,
      localName: tag.localName,
      qualifiedName: tag.qualifiedName,
      ...(tag.localName === "AttributeValue" &&
      enclosingAttribute?.isRoleAttribute
        ? { capturedText: "" }
        : {}),
    };

    if (tag.selfClosing) {
      if (frame.capturedText !== undefined) {
        values.push(frame.capturedText);
      }
    } else {
      stack.push(frame);
    }
    index = tagEnd + 1;
  }

  return stack.length === 0 ? values : [];
}

type HttpsProxyAgentModule = {
  HttpsProxyAgent: new (
    proxy: string,
    opts?: Record<string, unknown>,
  ) => import("http").Agent;
};

// The SEA build injects this loader so esbuild statically bundles the ESM-only
// dependency. Regular CommonJS builds fall back to a native runtime import.
declare const __az2awsImportHttpsProxyAgent:
  (() => Promise<HttpsProxyAgentModule>) | undefined;

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const runtimeImportHttpsProxyAgent = Function(
  'return import("https-proxy-agent")',
) as () => Promise<HttpsProxyAgentModule>;
const importHttpsProxyAgent =
  typeof __az2awsImportHttpsProxyAgent === "function"
    ? __az2awsImportHttpsProxyAgent
    : runtimeImportHttpsProxyAgent;

const getProxyUrl = (): string | undefined =>
  process.env.https_proxy ||
  process.env.HTTPS_PROXY ||
  process.env.http_proxy ||
  process.env.HTTP_PROXY;

interface BrowserOptions {
  disableSandbox?: boolean;
  noPrompt?: boolean;
  enableChromeSeamlessSso?: boolean;
  noDisableExtensions?: boolean;
  disableGpu?: boolean;
  incognito?: boolean;
  screenshotOnError?: string;
}

interface LoginContext {
  browserLockHeld?: boolean;
  strictNonInteractive?: boolean;
  screenshotOnError?: string;
  prompt?: typeof inquirer.prompt;
}

function browserMode(mode: string) {
  if (mode !== "cli" && mode !== "gui" && mode !== "debug") {
    throw new CLIError("Invalid mode");
  }
  return { headless: mode === "cli", cliProxy: mode !== "gui" };
}

interface Role {
  roleArn: string;
  principalArn: string;
}

function parseRoleMapping(value: string): Role | undefined {
  // Only the provider name excludes commas. A role path can even contain ",arn:".
  const pair = value.trim();
  const rolePrefix = /^arn:[\w-]+:iam::\d+:role\//;
  const roleFirst = rolePrefix.test(pair);
  const separator = roleFirst ? pair.lastIndexOf(",") : pair.indexOf(",");
  if (separator < 0) return;
  const left = pair.slice(0, separator).trimEnd();
  const right = pair.slice(separator + 1).trimStart();
  const [roleArn, principalArn] = roleFirst ? [left, right] : [right, left];
  if (
    !rolePrefix.test(roleArn) ||
    !/^arn:[\w-]+:iam::\d+:saml-provider\/[^,]+$/.test(principalArn)
  )
    return;
  return { roleArn, principalArn };
}

// Only print roles with a SAML provider in the same partition and account.
const SAML_PROVIDER =
  /^(arn:aws(?:-[a-z0-9]+)*:iam::\d{12}:)saml-provider\/[\w.-]{1,128}$/;
const ROLE_RESOURCE = /^role\/(?:[\x21-\x7e]{1,510}\/)?[\w+=,.@-]{1,64}$/;

function isListableRole({ roleArn, principalArn }: Role): boolean {
  const prefix = SAML_PROVIDER.exec(principalArn)?.[1];
  return !!(
    prefix &&
    roleArn.startsWith(prefix) &&
    ROLE_RESOURCE.test(roleArn.slice(prefix.length))
  );
}

function listRoleArns(assertion: string): string[] {
  const values = extractRoleAttributeValues(
    Buffer.from(assertion, "base64").toString("utf8"),
  );
  const roles = new Set<string>();
  let ignored = 0;
  for (const value of values) {
    const role = parseRoleMapping(value);
    if (role && isListableRole(role)) roles.add(role.roleArn);
    else ignored++;
  }
  if (ignored) {
    const message = `Ignored ${ignored} invalid SAML role mapping${ignored === 1 ? "" : "s"}.`;
    if (!roles.size) throw new CLIError(`No valid AWS roles found. ${message}`);
    console.warn(message);
  }
  if (!roles.size) throw new CLIError("No roles found in SAML response.");
  return [...roles].sort();
}

type AwsCredentials = ProfileCredentials;
type RoleDurationAnswers = {
  role?: string;
  durationHours?: string | number;
};

function printCredentialsReadyMessage(
  profileName: string,
  credentials: AwsCredentials,
): void {
  console.log();
  console.log(`Credentials expire at ${credentials.aws_expiration}.`);
  console.log(`Use them with AWS CLI by passing --profile "${profileName}".`);
}

function credentialProcessPayload(credentials: AwsCredentials): string {
  return JSON.stringify({
    Version: 1,
    AccessKeyId: credentials.aws_access_key_id,
    SecretAccessKey: credentials.aws_secret_access_key,
    SessionToken: credentials.aws_session_token,
    Expiration: credentials.aws_expiration,
  });
}

function handleBackgroundPromise(
  promise: Promise<unknown>,
  description: string,
): void {
  void promise.catch((error: unknown) => {
    const message = formatDebugErrorMessage(error);
    debug(`${description}: ${message}`);
  });
}

function printGuiFallbackHint(): void {
  console.log(
    "Login is taking longer than expected. If a browser prompt such as certificate selection is waiting for input, stop this run and retry with --mode=gui.",
  );
}

// Entra ID performs certificate-based and device-certificate authentication on
// dedicated hosts that request a TLS client certificate from the browser.
export function isCertificateAuthRequest(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return (
      hostname === "certauth.login.microsoftonline.com" ||
      hostname.endsWith(".certauth.login.microsoftonline.com") ||
      hostname === "device.login.microsoftonline.com"
    );
  } catch {
    return false;
  }
}

function printCertificateAuthHint(headless: boolean): void {
  if (headless) {
    console.warn(
      "Certificate-based authentication detected. az2aws will try to select a client certificate automatically. " +
        "If the login stalls or fails, rerun with --mode debug or --mode gui and select the certificate in the browser window.",
    );
  } else {
    console.warn(
      "Certificate-based authentication detected. If the login stalls, check the browser window for a certificate selection dialog.",
    );
  }
}

const AUTO_SELECT_CERTIFICATE_PREFERENCE_KEY =
  "managed_auto_select_certificate_for_urls";
// Chrome honors the AutoSelectCertificateForUrls enterprise policy through
// this profile preference. [*.]microsoftonline.com covers the Entra ID
// certificate authentication hosts (certauth.login / device.login).
const AUTO_SELECT_CERTIFICATE_PREFERENCE = JSON.stringify({
  pattern: "https://[*.]microsoftonline.com",
  filter: {},
});

/**
 * Chrome shows a native dialog when the IdP requests a client certificate,
 * which headless mode cannot display. Seeding this preference makes Chrome
 * auto-select the certificate instead of hanging. The az2aws entry is merged
 * with (and later removed from) any existing entries so user-managed
 * settings stay intact.
 */
export async function configureAutomaticCertificateSelectionAsync(
  userDataDir: string,
  profileDirectory: string,
  enabled: boolean,
): Promise<void> {
  const preferencesPath = path.join(
    userDataDir,
    profileDirectory,
    "Preferences",
  );

  let preferences: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(
      await fs.readFile(preferencesPath, "utf8"),
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Preferences file has an unexpected format");
    }
    preferences = parsed as Record<string, unknown>;
  } catch (error) {
    // Only a missing file is safe to create from scratch. Any other failure
    // (locked, unreadable, corrupted) could belong to a real Chrome profile
    // that must not be overwritten, so bail out without writing.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  const profileSection =
    preferences.profile &&
    typeof preferences.profile === "object" &&
    !Array.isArray(preferences.profile)
      ? (preferences.profile as Record<string, unknown>)
      : {};

  const existingValue = profileSection[AUTO_SELECT_CERTIFICATE_PREFERENCE_KEY];

  if (enabled) {
    // Append the az2aws entry, keeping any user-managed entries. A non-array
    // value is invalid for this preference and gets replaced.
    const entries: unknown[] = Array.isArray(existingValue)
      ? [...(existingValue as unknown[])]
      : [];
    if (entries.includes(AUTO_SELECT_CERTIFICATE_PREFERENCE)) {
      return;
    }
    entries.push(AUTO_SELECT_CERTIFICATE_PREFERENCE);
    profileSection[AUTO_SELECT_CERTIFICATE_PREFERENCE_KEY] = entries;
  } else {
    if (
      !Array.isArray(existingValue) ||
      !existingValue.includes(AUTO_SELECT_CERTIFICATE_PREFERENCE)
    ) {
      return;
    }
    const remainingEntries = existingValue.filter(
      (entry) => entry !== AUTO_SELECT_CERTIFICATE_PREFERENCE,
    );
    if (remainingEntries.length === 0) {
      delete profileSection[AUTO_SELECT_CERTIFICATE_PREFERENCE_KEY];
    } else {
      profileSection[AUTO_SELECT_CERTIFICATE_PREFERENCE_KEY] = remainingEntries;
    }
  }

  preferences.profile = profileSection;
  await fs.mkdir(path.dirname(preferencesPath), { recursive: true });
  await fs.writeFile(preferencesPath, JSON.stringify(preferences));
}

export const login = {
  async _createHttpsProxyAgentAsync(
    proxyUrl: string,
    proxyOptions?: Record<string, unknown>,
  ): Promise<import("http").Agent> {
    const { HttpsProxyAgent } = await importHttpsProxyAgent();
    return new HttpsProxyAgent(proxyUrl, proxyOptions);
  },

  async listRolesAsync(
    profileName: string,
    mode: string,
    options: BrowserOptions = {},
  ): Promise<string[]> {
    const originalConsoleLog = console.log;
    try {
      // Both progress messages and interactive Entra prompts belong on stderr.
      console.log = (...args: unknown[]) => console.error(...args);
      const browser = browserMode(mode);
      const profile = await this._loadProfileAsync(profileName);
      const assertion = await this._getSamlResponseAsync(
        profile,
        browser,
        options,
        {
          prompt: inquirer.createPromptModule({ output: process.stderr }),
        },
      );
      return listRoleArns(assertion);
    } finally {
      console.log = originalConsoleLog;
    }
  },

  async _getSamlResponseAsync(
    profile: ProfileConfig,
    browser: ReturnType<typeof browserMode>,
    options: BrowserOptions,
    context: LoginContext,
  ): Promise<string> {
    console.log(
      `Using AWS region ${profile.region || "(from AWS SDK defaults)"}`,
    );
    if (profile.region && profile.region.startsWith("us-gov")) {
      console.warn(
        "GovCloud region detected in profile. Note: Other AWS CLI operations " +
          "will use your AWS CLI default region. If needed, set it to match " +
          "this GovCloud region (us-gov-west-1 or us-gov-east-1).",
      );
    }
    let assertionConsumerServiceURL = AWS_SAML_ENDPOINT;
    if (profile.region && profile.region.startsWith("us-gov")) {
      assertionConsumerServiceURL = AWS_GOV_SAML_ENDPOINT;
    }
    if (profile.region && profile.region.startsWith("cn-")) {
      assertionConsumerServiceURL = AWS_CN_SAML_ENDPOINT;
    }

    console.log("Using AWS SAML endpoint", assertionConsumerServiceURL);

    const loginUrl = await this._createLoginUrlAsync(
      profile.azure_app_id_uri,
      profile.azure_tenant_id,
      assertionConsumerServiceURL,
    );
    return this._performLoginAsync(
      loginUrl,
      browser.headless,
      options.disableSandbox ?? false,
      browser.cliProxy || !!context.strictNonInteractive,
      options.noPrompt ?? false,
      profile.azure_default_username,
      profile.azure_default_password,
      options.enableChromeSeamlessSso ?? false,
      profile.azure_default_remember_me,
      options.noDisableExtensions ?? false,
      options.disableGpu ?? false,
      options.incognito ?? false,
      shouldAllowSensitiveOutput(),
      { ...context, screenshotOnError: options.screenshotOnError },
    );
  },

  async loginAsync(
    profileName: string,
    mode: string,
    disableSandbox: boolean,
    noPrompt: boolean,
    awsNoVerifySsl: boolean,
    enableChromeSeamlessSso: boolean,
    noDisableExtensions: boolean,
    disableGpu: boolean,
    incognito = false,
    credentialProcess = false,
    forceRefresh = false,
    screenshotOnError?: string,
  ): Promise<void> {
    const originalConsoleLog = console.log;
    const effectiveNoPrompt = credentialProcess ? true : noPrompt;

    try {
      if (credentialProcess) {
        console.log = (...args: unknown[]) => console.error(...args);
      }

      const browser = browserMode(mode);

      // Load environment overrides before consulting the cache so credentials
      // issued for an earlier tenant, application, role, or user cannot be
      // returned after the effective profile configuration changes.
      const profile = await this._loadProfileAsync(profileName);
      const serveCached = async (): Promise<boolean> => {
        if (!credentialProcess || forceRefresh) return false;
        const credentials =
          await credentialCache.getValidCachedCredentialsAsync(
            profileName,
            profile,
          );
        if (!credentials) return false;
        originalConsoleLog(credentialProcessPayload(credentials));
        return true;
      };

      if (await serveCached()) return;

      const run = async (browserLockHeld: boolean): Promise<void> => {
        // A direct sign-in can populate the cache while we wait for Chrome.
        if (browserLockHeld && (await serveCached())) return;
        const wiredToCredentialProcess = this._isManagedByCredentialProcess(
          profile,
          profileName,
        );

        const samlResponse = await this._getSamlResponseAsync(
          profile,
          browser,
          {
            disableSandbox,
            noPrompt: effectiveNoPrompt,
            enableChromeSeamlessSso,
            noDisableExtensions,
            disableGpu,
            incognito,
            screenshotOnError,
          },
          { browserLockHeld, strictNonInteractive: credentialProcess },
        );
        const roles = this._parseRolesFromSamlResponse(samlResponse);
        const useConfiguredRole = effectiveNoPrompt || wiredToCredentialProcess;
        const configuredRoleModeLabel =
          credentialProcess || wiredToCredentialProcess
            ? "--credential-process"
            : "--no-prompt";
        const { role, durationHours } =
          await this._askUserForRoleAndDurationAsync(
            roles,
            useConfiguredRole,
            profile.azure_default_role_arn,
            profile.azure_default_duration_hours,
            configuredRoleModeLabel,
          );

        // Profiles wired to credential_process must not receive static keys in
        // the shared credentials file: those keys take precedence over
        // credential_process in the AWS credential resolver, so they would
        // shadow the wiring and keep serving stale keys after expiry. Cache the
        // credentials for later credential_process runs instead.
        const credentials = await this._assumeRoleAsync(
          profileName,
          samlResponse,
          role,
          durationHours,
          awsNoVerifySsl,
          profile.region,
          !credentialProcess && !wiredToCredentialProcess,
        );

        if ((useConfiguredRole || roles.length === 1) && credentials) {
          console.log(`Signed in to AWS role ${role.roleArn}.`);
        }

        if (credentialProcess) {
          if (!credentials) {
            throw new CLIError("Unable to retrieve credentials.");
          }

          await credentialCache.setCachedCredentialsAsync(
            profileName,
            credentials,
            profile,
          );
          originalConsoleLog(credentialProcessPayload(credentials));
        } else if (wiredToCredentialProcess) {
          if (!credentials) {
            throw new CLIError("Unable to retrieve credentials.");
          }

          const cachePersisted =
            await credentialCache.setCachedCredentialsAsync(
              profileName,
              credentials,
              profile,
            );
          if (!cachePersisted) {
            throw new CLIError(
              "Unable to persist the credential cache; existing shared credentials were left unchanged.",
            );
          }
          // Profiles wired before credential caching was introduced may still
          // have static credentials. AWS resolves those before
          // credential_process, so remove the legacy section only after the
          // replacement credentials have been written successfully.
          await awsConfig.removeProfileCredentialsAsync(profileName);
          console.log(
            "Cached credentials for AWS CLI credential_process refresh.",
          );
          printCredentialsReadyMessage(profileName, credentials);
        }
      };
      const deadline = performance.now() + LOGIN_LOCK_TIMEOUT_MS;
      const signIn = (): Promise<void> => {
        if (!profile.azure_default_remember_me || incognito) return run(false);
        return withFileLock(
          paths.userDataDir || paths.chromium,
          () => run(true),
          Math.max(0, deadline - performance.now()),
        );
      };
      if (credentialProcess) {
        // Always take the refresh lock before the browser lock. Waiters can
        // then use the first process's credentials without starting Chrome.
        await credentialCache.withRefreshLock(
          profileName,
          async () => {
            if (!(await serveCached())) await signIn();
          },
          LOGIN_LOCK_TIMEOUT_MS,
        );
      } else {
        await signIn();
      }
    } finally {
      console.log = originalConsoleLog;
    }
  },

  async loginAll(
    mode: string,
    disableSandbox: boolean,
    noPrompt: boolean,
    awsNoVerifySsl: boolean,
    enableChromeSeamlessSso: boolean,
    forceRefresh: boolean,
    noDisableExtensions: boolean,
    disableGpu: boolean,
    incognito = false,
    screenshotOnError?: string,
  ): Promise<void> {
    const profiles = await awsConfig.getAz2awsProfileNames();

    for (const profile of profiles) {
      debug(`Check if profile ${profile} is expired or is about to expire`);
      if (!forceRefresh) {
        // Classic profiles keep credentials in the shared credentials file;
        // credential_process-wired profiles keep them in the az2aws cache.
        const rawProfileConfig = await awsConfig.getProfileConfigAsync(profile);
        const profileConfig = rawProfileConfig
          ? this._applyProfileEnvironment(rawProfileConfig)
          : undefined;
        const usesCredentialProcess =
          profileConfig !== undefined &&
          this._isManagedByCredentialProcess(profileConfig, profile);
        const hasLegacyCredentials =
          usesCredentialProcess &&
          (await awsConfig.hasProfileCredentialsAsync(profile));
        const credentialsFresh = usesCredentialProcess
          ? !hasLegacyCredentials &&
            (await credentialCache.isCacheFreshAsync(profile, profileConfig))
          : !(await awsConfig.isProfileAboutToExpireAsync(profile));
        if (credentialsFresh) {
          debug(`Profile ${profile} not yet due for refresh.`);
          continue;
        }
      }

      debug(`Run login for profile: ${profile}`);
      await this.loginAsync(
        profile,
        mode,
        disableSandbox,
        noPrompt,
        awsNoVerifySsl,
        enableChromeSeamlessSso,
        noDisableExtensions,
        disableGpu,
        incognito,
        false,
        false,
        screenshotOnError,
      );
    }
  },

  // Gather data from environment variables
  _loadProfileFromEnv(): { [key: string]: string } {
    const env: { [key: string]: string } = {};
    const options = [
      "azure_tenant_id",
      "azure_app_id_uri",
      "azure_app_id",
      "azure_default_username",
      "azure_default_password",
      "azure_default_role_arn",
      "azure_default_duration_hours",
      "azure_duration_hours",
    ];
    for (let i = 0; i < options.length; i++) {
      const opt = options[i];
      const envVar = process.env[opt];
      const envVarUpperCase = process.env[opt.toUpperCase()];

      if (envVar) {
        env[opt] = envVar;
      } else if (envVarUpperCase) {
        env[opt] = envVarUpperCase;
      }
    }
    debug("Environment");
    debug(this._redactProfileForDebug(env));
    return env;
  },

  _redactProfileForDebug(env: { [key: string]: string }): {
    [key: string]: string;
  } {
    return Object.fromEntries(
      Object.entries(env).map(([key, value]) => [
        key,
        key === "azure_default_duration_hours" ? value : REDACTED,
      ]),
    );
  },

  _redactArnForDebug(arn: string): string {
    const match = arn.match(/^(arn:[^:]+:iam::)[^:]+:(.+?\/).+$/);
    if (!match) {
      return arn;
    }

    return `${match[1]}${REDACTED}:${match[2]}${REDACTED}`;
  },

  _applyProfileEnvironment(profile: ProfileConfig): ProfileConfig {
    const effectiveProfile = normalizeProfileAliases(profile);
    const env = normalizeProfileAliases(
      this._loadProfileFromEnv() as ProfileConfig,
    );
    for (const prop in env) {
      if (env[prop]) {
        effectiveProfile[prop] = env[prop];
      }
    }
    return normalizeProfileAliases(effectiveProfile);
  },

  /**
   * Resolve the Chromium-based browser to drive. az2aws no longer bundles a
   * browser: `BROWSER_CHROME_BIN` wins, then an installed Chrome/Edge/Chromium
   * is auto-detected. Failing both is a configuration error.
   */
  async _resolveBrowserExecutableAsync(): Promise<string> {
    if (paths.chromeBin) {
      return paths.chromeBin;
    }

    if (isSystemChromeDetectionDisabled()) {
      throw new CLIError(
        "Browser auto-detection is disabled by BROWSER_USE_SYSTEM_CHROME. " +
          "Set BROWSER_CHROME_BIN to a Chromium-based browser executable, " +
          "or unset BROWSER_USE_SYSTEM_CHROME to enable auto-detection.",
      );
    }

    const systemChrome = await detectSystemChromeAsync();
    if (systemChrome) {
      debug(`Using system browser: ${systemChrome}`);
      return systemChrome;
    }

    throw new CLIError(
      "No Chromium-based browser found. az2aws drives an installed browser " +
        "and no longer bundles one. Install Google Chrome, Microsoft Edge, " +
        "or Chromium, or point BROWSER_CHROME_BIN at a Chromium-based " +
        "browser executable.",
    );
  },

  /**
   * True when the profile delegates credential retrieval to az2aws through
   * the AWS CLI `credential_process` setting. Entries pointing at other tools
   * are ignored so az2aws never interferes with them.
   */
  _isManagedByCredentialProcess(
    profile: ProfileConfig,
    profileName?: string,
  ): boolean {
    return isAz2awsCredentialProcess(profile.credential_process, {
      profileName,
    });
  },

  // Load the profile
  async _loadProfileAsync(profileName: string): Promise<ProfileConfig> {
    const rawProfile = await awsConfig.getProfileConfigAsync(profileName);

    if (!rawProfile)
      throw new CLIError(
        `Unknown profile '${profileName}'. You must configure it first with --configure.`,
      );

    const profile = this._applyProfileEnvironment(rawProfile);

    if (!profile.azure_tenant_id || !profile.azure_app_id_uri)
      throw new CLIError(
        `Profile '${profileName}' is not configured properly.`,
      );

    console.log(`Logging in with profile '${profileName}'...`);
    return profile;
  },

  /**
   * Create the Azure login SAML URL.
   * @param {string} appIdUri - The app ID URI
   * @param {string} tenantId - The Azure tenant ID
   * @param {string} assertionConsumerServiceURL - The AWS SAML endpoint that Azure should send the SAML response to
   * @returns {string} The login URL
   * @private
   */
  _createLoginUrlAsync(
    appIdUri: string,
    tenantId: string,
    assertionConsumerServiceURL: string,
  ): Promise<string> {
    debug("Generating UUID for SAML request");
    const id = crypto.randomUUID();

    const samlRequest = `
        <samlp:AuthnRequest xmlns="urn:oasis:names:tc:SAML:2.0:metadata" ID="id${id}" Version="2.0" IssueInstant="${new Date().toISOString()}" IsPassive="false" AssertionConsumerServiceURL="${escapeXml(assertionConsumerServiceURL)}" xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
            <Issuer xmlns="urn:oasis:names:tc:SAML:2.0:assertion">${escapeXml(appIdUri)}</Issuer>
            <samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress"></samlp:NameIDPolicy>
        </samlp:AuthnRequest>
        `;
    debug("Generated SAML request");

    debug("Deflating SAML");

    return new Promise((resolve, reject) => {
      zlib.deflateRaw(samlRequest, (err, samlBuffer) => {
        if (err) {
          return reject(err);
        }

        debug("Encoding SAML in base64");
        const samlBase64 = samlBuffer.toString("base64");

        const url = `https://login.microsoftonline.com/${tenantId}/saml2?SAMLRequest=${encodeURIComponent(
          samlBase64,
        )}`;
        debug("Created login URL", redactUrlForLogs(url));

        return resolve(url);
      });
    });
  },

  /**
   * Perform the login using Chrome.
   * @param {string} url - The login URL
   * @param {boolean} headless - True to hide the GUI, false to show it.
   * @param {boolean} disableSandbox - True to disable the Puppeteer sandbox.
   * @param {boolean} cliProxy - True to proxy input/output through the CLI, false to leave it in the GUI
   * @param {bool} [noPrompt] - Enable skipping of user prompting
   * @param {string} [defaultUsername] - The default username
   * @param {string} [defaultPassword] - The default password
   * @param {bool} [enableChromeSeamlessSso] - chrome seamless SSO
   * @param {bool} [rememberMe] - Enable remembering the session
   * @param {bool} [noDisableExtensions] - True to prevent Puppeteer from disabling Chromium extensions
   * @param {bool} [disableGpu] - Disables GPU Acceleration
   * @param {bool} [incognito] - Launch the login flow in an incognito browser context
   * @returns {Promise.<string>} The SAML response.
   * @private
   */
  async _performLoginAsync(
    url: string,
    headless: boolean,
    disableSandbox: boolean,
    cliProxy: boolean,
    noPrompt: boolean,
    defaultUsername: string,
    defaultPassword: string | undefined,
    enableChromeSeamlessSso: boolean,
    rememberMe: boolean,
    noDisableExtensions: boolean,
    disableGpu: boolean,
    incognito = false,
    allowSensitiveStateOutput = true,
    context: LoginContext = {},
  ): Promise<string> {
    debug("Loading login page in Chrome");

    let browser: Browser | undefined;
    let temporaryUserDataDir: string | undefined;
    const useRememberMe = rememberMe && !incognito;
    if (useRememberMe && !context.browserLockHeld) {
      return withFileLock(
        paths.userDataDir || paths.chromium,
        () =>
          this._performLoginAsync(
            url,
            headless,
            disableSandbox,
            cliProxy,
            noPrompt,
            defaultUsername,
            defaultPassword,
            enableChromeSeamlessSso,
            rememberMe,
            noDisableExtensions,
            disableGpu,
            incognito,
            allowSensitiveStateOutput,
            { ...context, browserLockHeld: true },
          ),
        LOGIN_LOCK_TIMEOUT_MS,
      );
    }

    try {
      const proxyUrl = getProxyUrl();
      const browserProxy = proxyUrl ? parseBrowserProxy(proxyUrl) : undefined;
      const args = headless
        ? []
        : incognito
          ? [`--window-size=${WIDTH},${HEIGHT}`]
          : [`--app=about:blank`, `--window-size=${WIDTH},${HEIGHT}`];
      if (disableSandbox) args.push("--no-sandbox");
      if (enableChromeSeamlessSso)
        args.push(
          `--auth-server-whitelist=${AZURE_AD_SSO}`,
          `--auth-negotiate-delegate-whitelist=${AZURE_AD_SSO}`,
        );
      debug(`rememberMe value: ${rememberMe} (type: ${typeof rememberMe})`);
      if (useRememberMe) {
        if (paths.userDataDir) {
          args.push(`--user-data-dir=${paths.userDataDir}`);
        } else {
          await fs.mkdir(paths.chromium, { recursive: true });
          args.push(`--user-data-dir=${paths.chromium}`);
        }

        // --profile-directory requires --user-data-dir to work properly
        if (paths.profileDir) {
          args.push(`--profile-directory=${paths.profileDir}`);
        }
      } else {
        // Create and track the directory in one turn so a signal cannot
        // interrupt us between the filesystem operation and registration.
        temporaryUserDataDir = mkdtempSync(
          path.join(os.tmpdir(), "az2aws-chromium-"),
        );
        temporaryProfiles.add(temporaryUserDataDir);
        args.push(`--user-data-dir=${temporaryUserDataDir}`);
      }

      if (incognito && rememberMe) {
        console.warn(
          "WARNING: Incognito mode overrides 'Stay logged in' and ignores saved Chrome profiles.",
        );
      }

      try {
        if (useRememberMe) {
          await configureAutomaticCertificateSelectionAsync(
            paths.userDataDir || paths.chromium,
            paths.profileDir || "Default",
            headless,
          );
        } else if (headless && temporaryUserDataDir) {
          await configureAutomaticCertificateSelectionAsync(
            temporaryUserDataDir,
            "Default",
            true,
          );
        }
      } catch (error) {
        debug(
          `Unable to configure automatic certificate selection: ${formatDebugErrorMessage(error)}`,
        );
      }

      if (browserProxy) {
        args.push(`--proxy-server=${browserProxy.server}`);
      }

      const ignoreDefaultArgs = noDisableExtensions
        ? ["--disable-extensions"]
        : [];

      if (disableGpu) {
        args.push("--disable-gpu");
      }

      const launchParams: {
        headless: boolean;
        pipe: boolean;
        handleSIGINT: boolean;
        handleSIGTERM: boolean;
        args: string[];
        ignoreDefaultArgs: string[];
        executablePath: string;
      } = {
        headless,
        // Keep browser control on inherited pipes, without a localhost CDP port.
        pipe: true,
        handleSIGINT: false,
        handleSIGTERM: false,
        args,
        ignoreDefaultArgs,
        executablePath: await this._resolveBrowserExecutableAsync(),
      };

      try {
        browser = await puppeteer.launch(launchParams);
      } catch (e) {
        if (
          e instanceof Error &&
          e.name === "TargetCloseError" &&
          useRememberMe &&
          !paths.userDataDir
        ) {
          debug(
            "Browser launch failed with TargetCloseError. Resetting managed browser profile.",
          );
          console.warn(
            "Browser profile appears incompatible. Resetting profile data and retrying...",
          );
          await fs.rm(paths.chromium, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 100,
          });
          await fs.mkdir(paths.chromium, { recursive: true });
          browser = await puppeteer.launch(launchParams);
        } else {
          throw e;
        }
      }

      // Wait for a bit as sometimes the browser isn't ready.
      await setTimeout(200);

      let page: Page;
      if (incognito) {
        const existingPages = await browser.pages();
        const context: BrowserContext = await browser.createBrowserContext();
        page = await context.newPage();
        await Promise.all(
          existingPages.map((existingPage) => existingPage.close()),
        );
        if (!headless) {
          await page.bringToFront();
        }
      } else {
        const pages = await browser.pages();
        page = pages[0];
      }
      await page.setExtraHTTPHeaders({
        "Accept-Language": "en",
      });
      await page.setViewport({ width: WIDTH - 15, height: HEIGHT - 35 });

      // Prevent redirection to AWS
      let samlResponseData;
      let signInClosed = false;
      let hasDetectedCertificateAuth = false;
      const proxyAuthSessions = new WeakMap<
        HTTPRequest["client"],
        Promise<unknown>
      >();
      const samlResponsePromise = new Promise<void>((resolve) => {
        // A closed GUI tab or browser will never post a SAML response. Wake
        // the waiter so the browser and its temporary profile are released.
        const onClose = () => {
          signInClosed = true;
          resolve();
        };
        browser?.once("disconnected", onClose);
        page.on("close", onClose);
        page.on("request", (req: HTTPRequest) => {
          const reqURL = req.url();
          const redactedURL = redactUrlForLogs(reqURL);
          debug(`Request: ${redactedURL}`);
          if (!hasDetectedCertificateAuth && isCertificateAuthRequest(reqURL)) {
            hasDetectedCertificateAuth = true;
            printCertificateAuthHint(headless);
          }
          if (
            reqURL === AWS_SAML_ENDPOINT ||
            reqURL === AWS_GOV_SAML_ENDPOINT ||
            reqURL === AWS_CN_SAML_ENDPOINT
          ) {
            resolve(undefined);
            samlResponseData = req.postData();
            handleBackgroundPromise(
              req.respond({
                status: 200,
                contentType: "text/plain",
                headers: {},
                body: "",
              }),
              `Failed to respond to intercepted request ${redactedURL}`,
            );
            // Keep ownership until finally has awaited browser.close().
            debug("Received SAML response");
          } else {
            let ready = Promise.resolve<unknown>(undefined);
            if (browserProxy?.credentials) {
              // Puppeteer enables its own auth handler for request interception.
              // Let our separate session handle auth exclusively; otherwise Chrome
              // can deliver the proxy challenge to Puppeteer, which has no credentials.
              // Configure each session before continuing its first request.
              const client = req.client;
              const configured = proxyAuthSessions.get(client);
              if (configured) {
                ready = configured;
              } else {
                ready = client.send("Fetch.enable", {
                  handleAuthRequests: false,
                  patterns: [{ urlPattern: "*" }],
                });
                proxyAuthSessions.set(client, ready);
              }
            }
            handleBackgroundPromise(
              browserProxy?.credentials
                ? ready.then(() => req.continue())
                : req.continue(),
              `Failed to continue intercepted request ${redactedURL}`,
            );
          }
        });
      });

      debug("Enabling request interception");
      await page.setRequestInterception(true);
      if (browserProxy?.credentials) {
        await authenticateBrowserProxyAsync(page, browserProxy);
      }

      try {
        // Only navigate once interception is on, so a fast SAML POST cannot slip past it.
        debug("Going to login page");
        await page.goto(url, { waitUntil: "domcontentloaded" });
      } catch (err) {
        if (err instanceof Error) {
          // An error will be thrown if you're still logged in cause the page.goto
          // will be a redirect to AWS. That's usually OK
          debug(
            `Error occurred during loading the first page: ${formatDebugErrorMessage(err)}`,
          );
        }
      }

      if (cliProxy) {
        let totalUnrecognizedDelay = 0;
        let passwordSubmittedAt: number | undefined;
        let hasPrintedGuiFallbackHint = false;
        for (;;) {
          if (samlResponseData || signInClosed) break;

          if (
            passwordSubmittedAt !== undefined &&
            !hasPrintedGuiFallbackHint &&
            !hasDetectedCertificateAuth &&
            Date.now() - passwordSubmittedAt > GUI_FALLBACK_HINT_DELAY
          ) {
            printGuiFallbackHint();
            hasPrintedGuiFallbackHint = true;
          }

          let foundState = false;
          for (let i = 0; i < states.length; i++) {
            const state = states[i];

            let selected;
            try {
              selected = await page.$(state.selector);
            } catch (err) {
              if (err instanceof Error) {
                // An error can be thrown if the page isn't in a good state.
                // If one occurs, try again after another loop.
                debug(
                  `Error when running state "${
                    state.name
                  }". ${formatDebugErrorMessage(err)}. Retrying...`,
                );
              }
              break;
            }

            if (selected) {
              foundState = true;
              debug(`Found state: ${state.name}`);

              await Promise.race([
                samlResponsePromise,
                state.handler(
                  page,
                  selected,
                  noPrompt,
                  defaultUsername,
                  defaultPassword,
                  useRememberMe,
                  allowSensitiveStateOutput,
                  context.strictNonInteractive,
                  context.prompt,
                ),
              ]);

              debug(`Finished state: ${state.name}`);
              if (state.name === "password input") {
                passwordSubmittedAt = Date.now();
              }

              break;
            }
          }

          if (foundState) {
            totalUnrecognizedDelay = 0;
          } else {
            debug("State not recognized!");
            if (totalUnrecognizedDelay > MAX_UNRECOGNIZED_PAGE_DELAY) {
              let message =
                "Unable to recognize page state! Try --mode=gui or --mode=debug.";
              if (context.screenshotOnError && allowSensitiveStateOutput) {
                try {
                  await saveErrorScreenshotAsync(
                    page,
                    context.screenshotOnError,
                  );
                  message += ` Screenshot saved to ${context.screenshotOnError}. Review it for sensitive information before sharing.`;
                } catch (error) {
                  message += ` Could not save screenshot: ${formatDebugErrorMessage(error)}`;
                }
              } else if (context.screenshotOnError) {
                message +=
                  " Screenshot capture is disabled in shared environments.";
              } else if (allowSensitiveStateOutput) {
                message +=
                  " To save a diagnostic image, explicitly pass --screenshot-on-error <new-file.png>.";
              }
              throw new CLIError(message);
            }

            totalUnrecognizedDelay += DELAY_ON_UNRECOGNIZED_PAGE;
            await setTimeout(DELAY_ON_UNRECOGNIZED_PAGE);
          }
        }
      } else {
        console.log("Please complete the login in the opened window");
        await samlResponsePromise;
      }

      if (!samlResponseData) {
        if (signInClosed) {
          throw new CLIError("Browser closed before sign-in completed.");
        }
        throw new Error("SAML response not found");
      }

      const samlResponse = querystring.parse(samlResponseData).SAMLResponse;

      if (!samlResponse) {
        throw new Error("SAML response not found");
      } else if (Array.isArray(samlResponse)) {
        throw new Error("SAML can't be an array");
      }

      debug("Found SAML response", {
        base64Length: samlResponse.length,
      });

      return samlResponse;
    } finally {
      try {
        if (browser) await browser.close();
      } finally {
        if (temporaryUserDataDir) {
          try {
            await fs.rm(temporaryUserDataDir, removalOptions);
          } catch (error) {
            debug(
              `Failed to remove temporary browser profile: ${formatDebugErrorMessage(error)}`,
            );
          } finally {
            temporaryProfiles.delete(temporaryUserDataDir);
          }
        }
      }
    }
  },

  /**
   * Parse AWS roles out of the SAML response
   * @param {string} assertion - The SAML assertion
   * @returns {Array.<{roleArn: string, principalArn: string}>} The roles
   * @private
   */
  _parseRolesFromSamlResponse(assertion: string): Role[] {
    debug("Converting assertion from base64 to UTF-8");
    const samlText = Buffer.from(assertion, "base64").toString("utf8");
    debug("Converted assertion from base64 to UTF-8", {
      xmlLength: samlText.length,
    });

    debug("Looking for role SAML attribute");
    const roleValues = extractRoleAttributeValues(samlText);
    const roles = roleValues.map((value) => {
      const role = parseRoleMapping(value);
      if (!role) throw new CLIError("Invalid role mapping in SAML response.");
      return role;
    });
    debug(
      "Found roles",
      roles.map((role) => ({
        roleArn: this._redactArnForDebug(role.roleArn),
        principalArn: this._redactArnForDebug(role.principalArn),
      })),
    );
    return roles;
  },

  /**
   * Ask the user for the role they want to use.
   * @param {Array.<{roleArn: string, principalArn: string}>} roles - The roles to pick from
   * @param {bool} [noPrompt] - Enable skipping of user prompting
   * @param {string} [defaultRoleArn] - The default role ARN
   * @param {number} [defaultDurationHours] - The default session duration in hours
   * @param {string} [nonInteractiveModeLabel] - CLI flag label to reference in
   * non-interactive errors
   * @returns {Promise.<{role: string, durationHours: number}>} The selected role and duration
   * @private
   */
  async _askUserForRoleAndDurationAsync(
    roles: Role[],
    noPrompt: boolean,
    defaultRoleArn: string,
    defaultDurationHours: string,
    nonInteractiveModeLabel = "--no-prompt",
  ): Promise<{
    role: Role;
    durationHours: number;
  }> {
    let role: Role | undefined;
    let durationHours = parseSessionDurationHours(defaultDurationHours) ?? 1;
    const questions: DistinctQuestion<RoleDurationAnswers>[] = [];
    if (roles.length === 0) {
      throw new CLIError("No roles found in SAML response.");
    } else if (
      noPrompt &&
      defaultRoleArn &&
      !roles.some((candidate) => candidate.roleArn === defaultRoleArn)
    ) {
      throw new CLIError(
        "Configured default role ARN was not found in the SAML response.",
      );
    } else if (roles.length === 1) {
      debug("Choosing the only role in response");
      role = roles[0];
    } else {
      if (noPrompt) {
        if (!defaultRoleArn) {
          throw new CLIError(
            `${nonInteractiveModeLabel} requires azure_default_role_arn when multiple roles are available.`,
          );
        }

        role = roles.find((r) => r.roleArn === defaultRoleArn);
        if (!role) {
          throw new CLIError(
            "Configured default role ARN was not found in the SAML response.",
          );
        }
        debug("Valid role found. No need to ask.");
      } else {
        debug("Asking user to choose role");
        questions.push({
          name: "role",
          message: "Role:",
          type: "select",
          choices: roles.map((r) => r.roleArn).sort(),
          default: defaultRoleArn,
        });
      }
    }

    if (noPrompt) {
      if (!defaultDurationHours) {
        debug("No default durationHours set. Using 1 hour.");
      } else {
        debug("Default durationHours found. No need to ask.");
      }
    } else {
      questions.push({
        name: "durationHours",
        message: "Session Duration Hours (up to 12):",
        type: "input",
        default: String(durationHours),
        validate: validateSessionDurationHours,
      });
    }

    // Don't prompt for questions if not needed, an unneeded TTYWRAP prevents node from exiting when
    // user is logged in and using multiple profiles --all-profiles and --no-prompt
    if (questions.length > 0) {
      const answers = await inquirer.prompt<RoleDurationAnswers>(questions);
      if (!role && answers.role) {
        role = roles.find((r) => r.roleArn === answers.role);
      }
      if (answers.durationHours) {
        const parsedDurationHours = parseSessionDurationHours(
          answers.durationHours,
        );
        if (parsedDurationHours === null) {
          throw new CLIError(sessionDurationHoursValidationMessage);
        }
        durationHours = parsedDurationHours;
      }
    }

    if (!role) {
      throw new Error(`Unable to find role`);
    }

    return { role, durationHours };
  },

  /**
   * Assume the role.
   * @param {string} profileName - The profile name
   * @param {string} assertion - The SAML assertion
   * @param {Role} role - The role to assume
   * @param {number} durationHours - The session duration in hours
   * @param {boolean} awsNoVerifySsl - Whether the AWS SDK STS client should
   * disable TLS certificate verification
   * @param {string} region - AWS region, if specified
   * @param {boolean} writeProfile - Whether to persist the credentials to the
   * AWS shared credentials file
   * @returns {Promise<AwsCredentials | undefined>} Retrieved credentials, or
   * undefined when STS does not return them
   * @private
   */
  async _assumeRoleAsync(
    profileName: string,
    assertion: string,
    role: Role,
    durationHours: number,
    awsNoVerifySsl: boolean,
    region: string,
    writeProfile = true,
  ): Promise<AwsCredentials | undefined> {
    console.log(`Assuming selected role in region ${region}...`);
    let stsOptions: STSClientConfig = {};

    if (awsNoVerifySsl) {
      console.warn(
        "WARNING: SSL certificate verification is disabled. " +
          "This makes the connection vulnerable to MITM attacks. " +
          "Consider using NODE_EXTRA_CA_CERTS environment variable instead.",
      );
    }

    const proxyUrl = getProxyUrl();
    if (proxyUrl) {
      const proxyOptions = awsNoVerifySsl ? { rejectUnauthorized: false } : {};
      stsOptions = {
        ...stsOptions,
        requestHandler: new NodeHttpHandler({
          httpsAgent: await this._createHttpsProxyAgentAsync(
            proxyUrl,
            proxyOptions,
          ),
        }),
      };
    } else if (awsNoVerifySsl) {
      stsOptions = {
        ...stsOptions,
        requestHandler: new NodeHttpHandler({
          httpsAgent: new Agent({
            rejectUnauthorized: false,
          }),
        }),
      };
    }

    if (region) {
      stsOptions = {
        ...stsOptions,
        region,
      };
    }

    const sts = new STS(stsOptions);
    const res = await sts.assumeRoleWithSAML({
      PrincipalArn: role.principalArn,
      RoleArn: role.roleArn,
      SAMLAssertion: assertion,
      DurationSeconds: Math.round(durationHours * 60 * 60),
    });

    if (!res.Credentials) {
      debug("Unable to get security credentials from AWS");
      return undefined;
    }

    if (
      !res.Credentials.AccessKeyId ||
      !res.Credentials.SecretAccessKey ||
      !res.Credentials.SessionToken ||
      !res.Credentials.Expiration
    ) {
      debug("Received incomplete credentials from AWS");
      throw new CLIError(
        "AWS returned incomplete credentials. One or more required fields " +
          "(AccessKeyId, SecretAccessKey, SessionToken, Expiration) are missing.",
      );
    }

    const credentials: AwsCredentials = {
      aws_access_key_id: res.Credentials.AccessKeyId,
      aws_secret_access_key: res.Credentials.SecretAccessKey,
      aws_session_token: res.Credentials.SessionToken,
      aws_expiration: res.Credentials.Expiration.toISOString(),
    };

    if (writeProfile) {
      await awsConfig.setProfileCredentialsAsync(profileName, credentials);
      printCredentialsReadyMessage(profileName, credentials);
    }

    return credentials;
  },
};
