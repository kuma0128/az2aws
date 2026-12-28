import { build } from "esbuild";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("shares one credential_process sign-in across concurrent cold starts without a saved browser", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "az2aws-refresh-"));
  try {
    const worker = path.join(directory, "worker.cjs");
    await build({
      stdin: {
        contents: `
          import fs from "node:fs/promises";
          import { setTimeout as delay } from "node:timers/promises";
          import { credentialCache } from "./src/credentialCache";
          import { login } from "./src/login";

          // Synchronize after all three processes observe the same cold cache.
          const read = credentialCache.getValidCachedCredentialsAsync.bind(credentialCache);
          credentialCache.getValidCachedCredentialsAsync = async (...args) => {
            credentialCache.getValidCachedCredentialsAsync = read;
            const initial = await read(...args);
            await fs.writeFile("ready-" + process.pid, "");
            while ((await fs.readdir(".")).filter(name => name.startsWith("ready-")).length < 3) {
              await delay(20);
            }
            return initial;
          };
          login._performLoginAsync = async () => {
            await fs.appendFile("sign-ins", "login\\n");
            await delay(150);
            return "unused";
          };
          login._parseRolesFromSamlResponse = () => [{ roleArn: "demo", principalArn: "provider" }];
          login._assumeRoleAsync = async () => ({
            aws_access_key_id: "test-" + process.pid,
            aws_secret_access_key: "test", aws_session_token: "test",
            aws_expiration: new Date(Date.now() + 3600000).toISOString(),
          });
          require("./src/index");
        `,
        resolveDir: process.cwd(),
      },
      platform: "node",
      format: "cjs",
      bundle: true,
      packages: "external",
      outfile: worker,
    });
    const config = path.join(directory, "config");
    await fs.writeFile(
      config,
      "[default]\nazure_tenant_id = tenant\nazure_app_id_uri = app\nazure_default_remember_me = false\n",
    );
    const run = () =>
      promisify(execFile)(process.execPath, [worker, "--credential-process"], {
        cwd: directory,
        env: {
          NODE_PATH: path.resolve("node_modules"),
          HOME: directory,
          USERPROFILE: directory,
          AWS_CONFIG_FILE: config,
          AWS_SHARED_CREDENTIALS_FILE: path.join(directory, "credentials"),
          AZ2AWS_CACHE_DIR: path.join(directory, "cache"),
          AZ2AWS_FAKE_LATEST_VERSION: "0.0.0",
        },
        timeout: 20_000,
      });
    const results = await Promise.all([run(), run(), run()]);
    expect(await fs.readFile(path.join(directory, "sign-ins"), "utf8")).toBe(
      "login\n",
    );
    expect(new Set(results.map(({ stdout }) => stdout)).size).toBe(1);
    expect(JSON.parse(results[0].stdout)).toMatchObject({
      Version: 1,
      SessionToken: "test",
    });
    expect(await fs.readdir(path.join(directory, "cache"))).toEqual([
      expect.stringMatching(/\.json$/),
    ]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 30_000);
