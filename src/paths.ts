import os from "os";
import path from "path";

const home = os.homedir();
const awsDir = path.join(home, ".aws");

function expandHome(value: string | undefined): string | undefined {
  if (value?.startsWith("~/") || value?.startsWith(`~${path.sep}`)) {
    return path.join(home, value.slice(2));
  }
  return value;
}

export const paths: {
  awsDir: string;
  config: string;
  credentials: string;
  chromium: string;
  az2awsCache: string;
  chromeBin?: string;
  userDataDir?: string;
  profileDir?: string;
  [key: string]: string | undefined;
} = {
  awsDir,
  config:
    expandHome(process.env.AWS_CONFIG_FILE) || path.join(awsDir, "config"),
  credentials:
    expandHome(process.env.AWS_SHARED_CREDENTIALS_FILE) ||
    path.join(awsDir, "credentials"),
  chromium: path.join(awsDir, "chromium"),
  az2awsCache:
    expandHome(process.env.AZ2AWS_CACHE_DIR) ||
    path.join(awsDir, "az2aws", "cache"),
  chromeBin: process.env.BROWSER_CHROME_BIN,
  userDataDir: process.env.BROWSER_USER_DATA_DIR,
  profileDir: process.env.BROWSER_PROFILE_DIR,
};
