import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

describe.skipIf(process.platform === "win32")(
  "Docker launcher isolation",
  () => {
    let directory: string;
    let env: NodeJS.ProcessEnv;

    beforeEach(async () => {
      directory = await fs.mkdtemp(
        path.join(os.tmpdir(), "az2aws-docker-test-"),
      );
      directory = await fs.realpath(directory);
      const bin = path.join(directory, "bin");
      await fs.mkdir(bin);
      await fs.writeFile(
        path.join(bin, "docker"),
        [
          "#!/bin/sh",
          'case "$1" in',
          '  --version) echo "${TEST_DOCKER_VERSION}"; exit 0 ;;',
          '  info) echo "${TEST_DOCKER_SECURITY_OPTIONS}"; exit 0 ;;',
          "esac",
          'printf "%s\\0" "$@"',
          "",
        ].join("\n"),
        { mode: 0o700 },
      );
      await fs.writeFile(
        path.join(bin, "id"),
        '#!/bin/sh\nif [ "$1" = -u ]; then echo "${TEST_UID:-1234}"; else echo 2345; fi\n',
        { mode: 0o700 },
      );
      env = {
        ...process.env,
        HOME: directory,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        XDG_CONFIG_HOME: "",
        AZ2AWS_DOCKER_AWS_DIR: "",
        AZ2AWS_DOCKER_SANDBOX: "",
        TEST_UID: "1234",
        TEST_DOCKER_VERSION: "Docker version 29.1.3, build f52814d",
        TEST_DOCKER_SECURITY_OPTIONS:
          "[name=seccomp,profile=builtin name=cgroupns]",
      };
    });

    afterEach(async () => {
      await fs.rm(directory, { recursive: true, force: true });
    });

    function launch(args: string[] = []) {
      return spawnSync("bash", [path.resolve("docker-launch.sh"), ...args], {
        env,
        encoding: "utf8",
      });
    }

    it("shares only a private dedicated directory and disables the sandbox explicitly", async () => {
      const result = launch(["--profile", "profile with spaces"]);
      expect(result.status, result.stderr).toBe(0);
      const args = result.stdout.split("\0").slice(0, -1);
      const awsDir = path.join(directory, ".config", "az2aws", "docker");
      expect(args[args.indexOf("--volume") + 1]).toBe(`${awsDir}:/tmp/.aws`);
      expect(args[args.indexOf("--user") + 1]).toBe("1234:2345");
      expect(args[args.indexOf("--env") + 1]).toBe("HOME=/tmp");
      expect(args).toContain("-i");
      expect(args).not.toContain("-t");
      expect(args.slice(-4)).toEqual([
        expect.stringMatching(
          /^docker\.io\/taiseiito1000\/az2aws:\d+\.\d+\.\d+$/,
        ),
        "--no-sandbox",
        "--profile",
        "profile with spaces",
      ]);
      expect((await fs.stat(awsDir)).mode & 0o777).toBe(0o700);
      expect(result.stderr).toContain("~/.aws is not shared");
    });

    it("honors an explicit dedicated directory and sandbox opt-in", async () => {
      env.AZ2AWS_DOCKER_AWS_DIR = path.join(directory, "selected profiles");
      env.AZ2AWS_DOCKER_SANDBOX = "1";
      await fs.mkdir(env.AZ2AWS_DOCKER_AWS_DIR, { mode: 0o700 });
      await fs.writeFile(path.join(env.AZ2AWS_DOCKER_AWS_DIR, "config"), "");
      const result = launch(["--version"]);
      expect(result.status, result.stderr).toBe(0);
      const args = result.stdout.split("\0").slice(0, -1);
      expect(args[args.indexOf("--volume") + 1]).toBe(
        `${env.AZ2AWS_DOCKER_AWS_DIR}:/tmp/.aws`,
      );
      expect(args).not.toContain("--no-sandbox");
      expect(args.at(-1)).toBe("--version");
      expect(result.stderr).toBe("");
    });

    it("refuses a group-writable directory before reading its config", async () => {
      const awsDir = path.join(directory, "shared");
      await fs.mkdir(awsDir);
      await fs.chmod(awsDir, 0o770);
      env.AZ2AWS_DOCKER_AWS_DIR = awsDir;
      const result = launch(["--configure"]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("0700");
      expect(result.stdout).toBe("");
      expect((await fs.stat(awsDir)).mode & 0o777).toBe(0o770);
    });

    it("leaves stdin detached for credential_process", () => {
      const result = launch(["--profile=docker", "--credential-process"]);
      expect(result.status, result.stderr).toBe(0);
      const args = result.stdout.split("\0");
      expect(args).not.toContain("-i");
      expect(args).not.toContain("-t");
      expect(args).toContain("--credential-process");
    });

    it("treats a profile named --credential-process as an option value", () => {
      const result = launch(["-fp", "--credential-process"]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.split("\0")).toContain("-i");
    });

    it("keeps a terminal for prompts when stdout is redirected", async () => {
      const command =
        'bash ./docker-launch.sh --configure > "$HOME/docker-args"';
      const scriptArgs =
        process.platform === "darwin"
          ? ["-q", "/dev/null", "sh", "-c", command]
          : ["-qec", command, "/dev/null"];
      const result = spawnSync("script", scriptArgs, {
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(result.status, result.stderr).toBe(0);
      const args = (
        await fs.readFile(path.join(directory, "docker-args"), "utf8")
      ).split("\0");
      expect(args).toContain("-i");
      expect(args).toContain("-t");
    });

    it("keeps the caller's UID with Podman", () => {
      env.TEST_DOCKER_VERSION = "podman version 5.6.2";
      const result = launch(["--version"]);
      expect(result.status, result.stderr).toBe(0);
      const args = result.stdout.split("\0").slice(0, -1);
      expect(args).toContain("--userns=keep-id");
      expect(args[args.indexOf("--user") + 1]).toBe("1234:2345");
    });

    it("maps container root to the caller with rootless Docker", () => {
      env.TEST_DOCKER_SECURITY_OPTIONS =
        "[name=seccomp,profile=builtin name=rootless name=cgroupns]";
      const result = launch(["--version"]);
      expect(result.status, result.stderr).toBe(0);
      const args = result.stdout.split("\0").slice(0, -1);
      expect(args[args.indexOf("--user") + 1]).toBe("0:0");
      expect(args).not.toContain("--userns=keep-id");
    });

    it("explains why the private directory cannot be used with userns-remap", () => {
      env.TEST_DOCKER_SECURITY_OPTIONS =
        "[name=seccomp,profile=builtin name=userns]";
      const result = launch(["--configure"]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("userns-remap");
      expect(result.stdout).toBe("");
    });

    it("refuses to replace the image's non-root user with host root", () => {
      env.TEST_UID = "0";
      const result = launch();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("non-root user");
      expect(result.stdout).toBe("");
    });
  },
);
