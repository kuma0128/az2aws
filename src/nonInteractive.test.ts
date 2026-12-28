import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it("prints only role ARNs and leaves AWS files untouched with --list-roles", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "az2aws-roles-"));
  try {
    const role = "arn:aws:iam::123456789012:role/Reader";
    const provider = "arn:aws:iam::123456789012:saml-provider/Entra";
    const assertion = Buffer.from(
      `<Attribute Name="https://aws.amazon.com/SAML/Attributes/Role">
        <AttributeValue>${provider},${role}</AttributeValue>
        <AttributeValue>${role},${provider}</AttributeValue>
      </Attribute>`,
    ).toString("base64");
    const bundle = await build({
      stdin: {
        contents: `import { login } from "./src/login";
          login._performLoginAsync = async () => "${assertion}";
          login._assumeRoleAsync = async () => { throw new Error("Unexpected STS call"); };
          require("./src/index");`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
      packages: "external",
    });
    const config =
      "[profile test]\nazure_tenant_id=tenant\nazure_app_id_uri=app\ncredential_process=az2aws --profile=test --credential-process\n";
    const configFile = path.join(dir, "config");
    await fs.writeFile(configFile, config);
    const child = spawnSync(
      process.execPath,
      ["-", "--list-roles", "--no-prompt"],
      {
        input: bundle.outputFiles[0].text,
        cwd: dir,
        encoding: "utf8",
        timeout: 15_000,
        env: {
          HOME: dir,
          USERPROFILE: dir,
          NODE_PATH: path.resolve("node_modules"),
          AWS_PROFILE: "test",
          AWS_CONFIG_FILE: configFile,
          AWS_SHARED_CREDENTIALS_FILE: path.join(dir, "credentials"),
          AZ2AWS_CACHE_DIR: path.join(dir, "cache"),
          AZ2AWS_FAKE_LATEST_VERSION: "99.0.0",
        },
      },
    );
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    expect(child.stdout).toBe(role + "\n");
    expect(child.stderr).toContain("Logging in with profile 'test'");
    expect(child.stderr).not.toContain("Update available!");
    expect(child.stderr).not.toContain(provider);
    expect(child.stderr).not.toContain(assertion);
    expect(await fs.readFile(configFile, "utf8")).toBe(config);
    expect(await fs.readdir(dir)).toEqual(["config"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 20_000);

it("leaves stdout empty when a credential_process login requires a password", async () => {
  const bundle = await build({
    stdin: {
      contents: `import {states} from './src/loginStates';
        console.log = () => {};
        states.find(state => state.name === 'password input').handler(
          {$: async () => null}, {}, true, '', undefined, false, false, true
        ).catch(error => { process.stderr.write(error.message); process.exitCode = 2; });`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
  });
  // Real Inquirer and piped stdin/stdout: mocking console.log cannot hide a
  // prompt that writes directly to stdout.
  const child = spawnSync(process.execPath, ["-"], {
    input: bundle.outputFiles[0].text,
    encoding: "utf8",
    timeout: 5_000,
  });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(2);
  expect(child.stdout).toBe("");
  expect(child.stderr).toContain("Authentication requires user input");
});
