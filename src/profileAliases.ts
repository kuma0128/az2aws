import type { ProfileConfig } from "./awsConfig";

function getProfileStringValue(profile: ProfileConfig, key: string): string {
  const value = profile[key];
  if (typeof value !== "string") {
    return "";
  }

  const trimmedValue = value.trim();
  if (trimmedValue.length < 2) {
    return trimmedValue;
  }

  const firstChar = trimmedValue[0];
  const lastChar = trimmedValue[trimmedValue.length - 1];
  const quotePairs: Record<string, string> = {
    '"': '"',
    "'": "'",
    "`": "`",
  };

  const unquotedValue =
    quotePairs[firstChar] === lastChar
      ? trimmedValue.slice(1, -1).trim()
      : trimmedValue;

  return unquotedValue.replace(/\\#/g, "#");
}

// Configuration and login must resolve saved aliases in the same order.
export function normalizeProfileAliases(profile: ProfileConfig): ProfileConfig {
  const normalized = { ...profile };
  const appId =
    getProfileStringValue(profile, "azure_app_id_uri") ||
    getProfileStringValue(profile, "azure_app_id");
  if (appId) normalized.azure_app_id_uri = appId;

  const hours =
    getProfileStringValue(profile, "azure_default_duration_hours") ||
    getProfileStringValue(profile, "azure_duration_hours");
  if (hours) normalized.azure_default_duration_hours = hours;

  return normalized;
}
