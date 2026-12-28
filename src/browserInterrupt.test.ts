import { build } from "esbuild";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

// Windows terminates a process directly when sent a signal via child.kill().
it.skipIf(process.platform === "win32").each([
  { signal: "SIGINT", remember: false, mode: "cli" },
  { signal: "SIGTERM", remember: false, mode: "gui" },
  { signal: "SIGINT", remember: true, mode: "cli" },
] as const)(
  "cleans up during browser launch ($signal, $mode, remember=$remember)",
  async ({ signal, remember, mode }) => {
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "az2aws-interrupt-"),
    );
    const executable = path.join(directory, "cli.cjs");
    const chrome = path.join(directory, "chrome");
    const saved = path.join(directory, "saved");
    const config = path.join(directory, "config");
    try {
      await build({
        entryPoints: ["src/index.ts"],
        platform: "node",
        format: "cjs",
        bundle: true,
        packages: "external",
        outfile: executable,
      });
      await fs.mkdir(saved);
      await fs.writeFile(path.join(saved, "sentinel"), "keep");
      await fs.writeFile(
        config,
        `[default]\nazure_tenant_id = tenant\nazure_app_id_uri = app\nazure_default_remember_me = ${remember}\n`,
      );
      // Never open a real login page. Keep Puppeteer's pipe open during launch.
      await fs.writeFile(
        chrome,
        '#!/bin/sh\necho $$ > "$HOME/started"\nexec sleep 30\n',
        { mode: 0o700 },
      );
      const child = spawn(
        process.execPath,
        [executable, "--credential-process", "--mode", mode],
        {
          cwd: directory,
          env: {
            NODE_PATH: path.resolve("node_modules"),
            PATH: "/usr/bin:/bin",
            HOME: directory,
            TMPDIR: directory,
            AWS_CONFIG_FILE: config,
            AWS_SHARED_CREDENTIALS_FILE: path.join(directory, "credentials"),
            AZ2AWS_CACHE_DIR: path.join(directory, "cache"),
            AZ2AWS_FAKE_LATEST_VERSION: "0.0.0",
            BROWSER_CHROME_BIN: chrome,
            BROWSER_USER_DATA_DIR: saved,
          },
          stdio: "ignore",
        },
      );
      const exited = once(child, "exit");
      const temporary = async () =>
        (await fs.readdir(directory)).filter((name) =>
          name.startsWith("az2aws-chromium-"),
        );
      try {
        const browserPid = await vi.waitFor(
          async () => {
            const pid = Number(
              await fs.readFile(path.join(directory, "started"), "utf8"),
            );
            expect(pid).toBeGreaterThan(1);
            return pid;
          },
          { timeout: 15_000 },
        );
        expect(await temporary()).toHaveLength(remember ? 0 : 1);
        child.kill(signal);
        expect(await exited).toEqual([1, null]);
        await vi.waitFor(
          () => {
            expect(() => process.kill(browserPid, 0)).toThrow(
              expect.objectContaining({ code: "ESRCH" }),
            );
          },
          { timeout: 3_000 },
        );
        expect(await temporary()).toEqual([]);
        expect(await fs.readFile(path.join(saved, "sentinel"), "utf8")).toBe(
          "keep",
        );
        expect(await fs.readdir(path.join(directory, "cache"))).toEqual([]);
        expect(await fs.readdir(directory)).not.toContain("saved.lock");
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGTERM");
          await exited;
        }
      }
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  },
  25_000,
);
