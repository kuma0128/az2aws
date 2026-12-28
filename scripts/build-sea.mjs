#!/usr/bin/env node
// Build a standalone az2aws executable with Node Single Executable
// Applications (SEA): bundle the CLI with esbuild, generate the SEA blob, and
// inject it into the official Node.js binary for the requested target.
//
// Usage:
//   node scripts/build-sea.mjs [--target <target>] [--archive]
//
// Targets: linux-x64, linux-arm64, darwin-x64, darwin-arm64, win-x64
// (darwin targets must be built on macOS because injection re-signs the
// binary with codesign; the blob itself is platform-independent).
//
// The Node.js runtime downloaded for the target matches the version running
// this script, so CI pins the runtime through actions/setup-node.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import postject from "postject";
import { buildBundle, writeDependencyNotices } from "./bundle.mjs";

const SUPPORTED_TARGETS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win-x64",
];
// Fixed fuse from the Node.js SEA documentation.
const SEA_FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

async function downloadAsync(url) {
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Download failed with HTTP ${res.status}: ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function verifyNodeDownload(data, shasums, assetName) {
  let expectedDigest;
  for (const line of shasums.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match?.[2] === assetName) {
      expectedDigest = match[1].toLowerCase();
      break;
    }
  }

  if (!expectedDigest) {
    throw new Error(`No checksum found for '${assetName}' in SHASUMS256.txt.`);
  }

  const actualDigest = crypto.createHash("sha256").update(data).digest("hex");
  if (actualDigest !== expectedDigest) {
    throw new Error(
      `Checksum mismatch for '${assetName}': expected ${expectedDigest}, received ${actualDigest}.`,
    );
  }
  console.log(`Verified ${assetName} (sha256 ${actualDigest})`);
}

const hostTarget = `${process.platform === "win32" ? "win" : process.platform}-${process.arch}`;
const target = argValue("--target") ?? hostTarget;
if (!SUPPORTED_TARGETS.includes(target)) {
  throw new Error(
    `Unsupported target '${target}'. Supported: ${SUPPORTED_TARGETS.join(", ")}`,
  );
}
const isDarwinTarget = target.startsWith("darwin");
const isWindowsTarget = target === "win-x64";
if (isDarwinTarget && process.platform !== "darwin") {
  throw new Error(
    "darwin targets must be built on macOS (codesign is required).",
  );
}

const seaDir = path.join(repoRoot, "dist", "sea");
const binDir = path.join(repoRoot, "dist", "bin");
fs.rmSync(seaDir, { recursive: true, force: true });
fs.mkdirSync(seaDir, { recursive: true });
fs.mkdirSync(binDir, { recursive: true });

// --- 1. Bundle the CLI into a single CommonJS file ---------------------------
const bundlePath = path.join(seaDir, "az2aws.cjs");
const metafile = await buildBundle({ outfile: bundlePath });
const noticesPath = path.join(seaDir, "THIRD_PARTY_NOTICES.txt");
await writeDependencyNotices(metafile, noticesPath);

// SEA evaluates the main script directly; drop the CLI shebang line.
const bundleSource = fs.readFileSync(bundlePath, "utf8");
if (bundleSource.startsWith("#!")) {
  fs.writeFileSync(
    bundlePath,
    bundleSource.slice(bundleSource.indexOf("\n") + 1),
  );
}

// --- 2. Generate the (platform-independent) SEA blob -------------------------
const seaConfigPath = path.join(seaDir, "sea-config.json");
const blobPath = path.join(seaDir, "az2aws.blob");
fs.writeFileSync(
  seaConfigPath,
  JSON.stringify({
    main: bundlePath,
    output: blobPath,
    disableExperimentalSEAWarning: true,
  }),
);
execFileSync(process.execPath, ["--experimental-sea-config", seaConfigPath], {
  stdio: "inherit",
});

// --- 3. Fetch the official Node.js binary for the target ---------------------
const nodeVersion = process.version;
const nodeDistributionUrl = `https://nodejs.org/dist/${nodeVersion}`;
const nodeShasums = (
  await downloadAsync(`${nodeDistributionUrl}/SHASUMS256.txt`)
).toString("utf8");
// SEA also redistributes Node and its bundled third-party libraries.
fs.appendFileSync(
  noticesPath,
  "\n\nNode.js " +
    nodeVersion +
    "\n\n" +
    (
      await downloadAsync(
        `https://raw.githubusercontent.com/nodejs/node/${nodeVersion}/LICENSE`,
      )
    ).toString("utf8"),
);
const outPath = path.join(
  binDir,
  `az2aws-${target}${isWindowsTarget ? ".exe" : ""}`,
);

if (isWindowsTarget) {
  const assetName = "win-x64/node.exe";
  const nodeBinary = await downloadAsync(`${nodeDistributionUrl}/${assetName}`);
  verifyNodeDownload(nodeBinary, nodeShasums, assetName);
  fs.writeFileSync(outPath, nodeBinary);
} else {
  const tarName = `node-${nodeVersion}-${target}`;
  const assetName = `${tarName}.tar.gz`;
  const tarPath = path.join(seaDir, `${tarName}.tar.gz`);
  const nodeArchive = await downloadAsync(
    `${nodeDistributionUrl}/${assetName}`,
  );
  verifyNodeDownload(nodeArchive, nodeShasums, assetName);
  fs.writeFileSync(tarPath, nodeArchive);
  const nodeBinary = execFileSync(
    "tar",
    ["-xzf", tarPath, "-O", `${tarName}/bin/node`],
    { maxBuffer: 1024 * 1024 * 1024 },
  );
  fs.writeFileSync(outPath, nodeBinary);
}

// --- 4. Inject the blob (and re-sign on macOS) --------------------------------
if (isDarwinTarget) {
  execFileSync("codesign", ["--remove-signature", outPath], {
    stdio: "inherit",
  });
}
await postject.inject(outPath, "NODE_SEA_BLOB", fs.readFileSync(blobPath), {
  sentinelFuse: SEA_FUSE,
  ...(isDarwinTarget ? { machoSegmentName: "NODE_SEA" } : {}),
});
if (isDarwinTarget) {
  execFileSync("codesign", ["--sign", "-", outPath], { stdio: "inherit" });
}
if (!isWindowsTarget) {
  fs.chmodSync(outPath, 0o755);
}
console.log(`Built ${outPath}`);

// --- 5. Smoke test when the binary can run on this host ----------------------
if (target === hostTarget) {
  const reportedVersion = execFileSync(outPath, ["--version"], {
    encoding: "utf8",
  }).trim();
  const expectedVersion = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
  ).version;
  if (reportedVersion !== expectedVersion) {
    throw new Error(
      `Smoke test failed: --version printed '${reportedVersion}', expected '${expectedVersion}'`,
    );
  }
  console.log(`Smoke test passed: --version -> ${reportedVersion}`);

  // Exercise bundled config parsing, command generation, process locking and
  // cached credential_process output, using only synthetic credentials. A
  // missing browser path makes an accidental cache miss fail without sign-in.
  const smokeDir = path.join(seaDir, "smoke");
  fs.mkdirSync(smokeDir, { recursive: true, mode: 0o700 });
  const smokeEnv = {
    ...process.env,
    AWS_CONFIG_FILE: path.join(smokeDir, "config"),
    AWS_SHARED_CREDENTIALS_FILE: path.join(smokeDir, "credentials"),
    AZ2AWS_CACHE_DIR: path.join(smokeDir, "cache"),
    BROWSER_USER_DATA_DIR: path.join(smokeDir, "browser"),
    BROWSER_CHROME_BIN: path.join(smokeDir, "missing-browser"),
    AZ2AWS_FAKE_LATEST_VERSION: expectedVersion,
  };
  for (const key of Object.keys(smokeEnv)) {
    if (/^azure_/i.test(key)) delete smokeEnv[key];
  }
  const seedPath = path.join(seaDir, "seed-smoke.cjs");
  await esbuild.build({
    stdin: {
      contents: `
        import { awsConfig } from './src/awsConfig';
        import { credentialCache } from './src/credentialCache';
        import { buildCredentialProcessCommand } from './src/credentialProcess';
        (async () => {
          const profileName = 'binary smoke';
          const profile = {
            azure_tenant_id: 'dummy', azure_app_id_uri: 'https://example.invalid',
            azure_default_username: 'dummy', azure_default_role_arn: 'dummy',
            azure_default_duration_hours: '1', azure_default_remember_me: true,
            region: 'us-east-1',
            credential_process: buildCredentialProcessCommand(profileName, process.platform, {
              standalone: true, executablePath: process.argv[2],
            }),
          };
          await awsConfig.setProfileConfigValuesAsync(profileName, profile);
          const saved = await credentialCache.setCachedCredentialsAsync(profileName, {
            aws_access_key_id: 'DUMMY_BINARY_SMOKE', aws_secret_access_key: 'dummy',
            aws_session_token: 'dummy==', aws_expiration: new Date(Date.now() + 3600000).toISOString(),
          }, profile);
          if (!saved) throw new Error('Failed to seed smoke cache');
        })().catch(error => { console.error(error.message); process.exitCode = 1; });
      `,
      resolveDir: repoRoot,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: seedPath,
  });
  execFileSync(process.execPath, [seedPath, outPath], {
    env: smokeEnv,
    stdio: "inherit",
  });
  const credentialOutput = JSON.parse(
    execFileSync(
      outPath,
      [
        "--profile=binary smoke",
        "--credential-process",
        "--enable-chrome-network-service",
      ],
      {
        env: smokeEnv,
        encoding: "utf8",
        timeout: 20000,
        stdio: ["ignore", "pipe", "pipe"],
      },
    ),
  );
  if (
    credentialOutput.Version !== 1 ||
    credentialOutput.AccessKeyId !== "DUMMY_BINARY_SMOKE" ||
    credentialOutput.SessionToken !== "dummy=="
  ) {
    throw new Error("Smoke test failed: unexpected credential_process payload");
  }
  console.log(
    "Smoke test passed: standalone credential_process cache and lock",
  );
} else {
  console.log(`Skipping smoke test (host is ${hostTarget}, target ${target})`);
}

// --- 6. Optionally create the release archive + checksum ---------------------
if (hasFlag("--archive")) {
  const releaseDir = path.join(repoRoot, "dist", "release");
  fs.mkdirSync(releaseDir, { recursive: true });

  const [osPart, archPart] = target.split("-");
  const osName = isWindowsTarget ? "windows" : osPart;
  const binaryName = isWindowsTarget ? "az2aws.exe" : "az2aws";
  const assetPath = path.join(
    releaseDir,
    `az2aws-${osName}-${archPart}.${isWindowsTarget ? "zip" : "tar.gz"}`,
  );

  const stageDir = path.join(seaDir, `stage-${target}`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  fs.copyFileSync(outPath, path.join(stageDir, binaryName));
  fs.copyFileSync(
    path.join(repoRoot, "LICENSE"),
    path.join(stageDir, "LICENSE"),
  );
  fs.copyFileSync(noticesPath, path.join(stageDir, "THIRD_PARTY_NOTICES.txt"));
  if (!isWindowsTarget) {
    fs.chmodSync(path.join(stageDir, binaryName), 0o755);
  }

  fs.rmSync(assetPath, { force: true });
  if (isWindowsTarget) {
    // Git Bash can put GNU tar ahead of Windows bsdtar. GNU tar -a can
    // silently write an uncompressed tar archive to a .zip file.
    const files = [binaryName, "LICENSE", "THIRD_PARTY_NOTICES.txt"];
    const options = { cwd: stageDir, stdio: "inherit" };
    if (process.platform === "win32") {
      const root = process.env.SystemRoot || process.env.windir;
      if (!root)
        throw new Error("Cannot locate Windows tar.exe without SystemRoot");
      const tar = path.join(root, "System32", "tar.exe");
      const relativePath = path.relative(stageDir, assetPath);
      execFileSync(
        tar,
        ["--format=zip", "-cf", relativePath, ...files],
        options,
      );
    } else {
      execFileSync("zip", ["-qX", assetPath, ...files], options);
    }
  } else {
    execFileSync(
      "tar",
      [
        "-czf",
        assetPath,
        "-C",
        stageDir,
        binaryName,
        "LICENSE",
        "THIRD_PARTY_NOTICES.txt",
      ],
      {
        stdio: "inherit",
      },
    );
  }

  const archive = fs.readFileSync(assetPath);
  if (isWindowsTarget && archive.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Missing ZIP local file header in ${assetPath}`);
  }
  const digest = crypto.createHash("sha256").update(archive).digest("hex");
  fs.writeFileSync(
    `${assetPath}.sha256`,
    `${digest}  ${path.basename(assetPath)}\n`,
  );
  console.log(`Created ${assetPath} (sha256 ${digest})`);
}
