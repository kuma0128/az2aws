import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import https from "https";
import { EventEmitter } from "events";
import { checkForUpdate } from "./updateNotifier";

vi.mock("fs");
vi.mock("https");
vi.mock("node:sea", () => ({ isSea: vi.fn(() => false) }));

// Sorts above any release and carries terminal control characters.
const UNSAFE_VERSION = "99.0.0\u001b[2J\nRun: unexpected command";

function mockRegistryResponse(body: string): void {
  vi.mocked(https.get).mockImplementation((_url, _opts, cb) => {
    const res = new EventEmitter() as EventEmitter & { statusCode: number };
    res.statusCode = 200;
    process.nextTick(() => {
      res.emit("data", Buffer.from(body));
      res.emit("end");
    });
    const callback = cb as (res: EventEmitter) => void;
    callback(res);
    return new EventEmitter() as never;
  });
}

describe("checkForUpdate version validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fs.readFileSync).mockImplementation(() => {
      throw new Error("ENOENT");
    });
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined as never);
    vi.mocked(fs.chmodSync).mockImplementation(() => undefined as never);
    vi.mocked(fs.writeFileSync).mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ignores a registry version containing control characters", async () => {
    mockRegistryResponse(JSON.stringify({ version: UNSAFE_VERSION }));

    await expect(checkForUpdate("1.5.0")).resolves.toBeNull();
    expect(https.get).toHaveBeenCalled();
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it("ignores a registry version that is not a string", async () => {
    mockRegistryResponse(JSON.stringify({ version: 99 }));

    await expect(checkForUpdate("1.5.0")).resolves.toBeNull();
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it("refetches when the cached version is not a plain version", async () => {
    vi.mocked(fs.readFileSync).mockReturnValue(
      JSON.stringify({
        latestVersion: UNSAFE_VERSION,
        checkedAt: Date.now(),
      }),
    );
    mockRegistryResponse(JSON.stringify({ version: "2.0.0" }));

    const message = await checkForUpdate("1.5.0");

    expect(https.get).toHaveBeenCalled();
    expect(message).toContain("1.5.0 -> 2.0.0");
    expect(message).not.toContain("\u001b");
  });

  it("still reports prerelease versions", async () => {
    mockRegistryResponse(JSON.stringify({ version: "2.0.0-beta.1" }));

    const message = await checkForUpdate("1.5.0");

    expect(message).toContain("1.5.0 -> 2.0.0-beta.1");
    expect(fs.writeFileSync).toHaveBeenCalled();
  });
});
