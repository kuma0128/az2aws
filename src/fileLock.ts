import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { lock } from "proper-lockfile";
import { CLIError } from "./CLIError";

/** Resolve directory symlinks even before the resource exists. */
export async function acquireFileLock(
  resource: string,
  timeoutMs: number,
  onCompromised?: (error: Error) => void,
) {
  const absolutePath = path.resolve(resource);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true, mode: 0o700 });
  let resolvedPath: string;
  try {
    resolvedPath = await fs.realpath(absolutePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    resolvedPath = path.join(
      await fs.realpath(path.dirname(absolutePath)),
      path.basename(absolutePath),
    );
  }

  // Keep the lock beside the resource: browser recovery may delete its data
  // directory, and atomic config writes replace the file's inode.
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try {
      const release = await lock(resolvedPath, {
        realpath: false,
        stale: 30_000,
        update: 10_000,
        ...(onCompromised && { onCompromised }),
      });
      return { resolvedPath, release };
    } catch (error) {
      // proper-lockfile's retries also retry permanent errors such as EROFS.
      if ((error as NodeJS.ErrnoException).code !== "ELOCKED") throw error;
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        throw new CLIError(
          "Timed out waiting for another az2aws process to finish. Retry after it completes.",
        );
      }
      await delay(Math.min(100, remaining));
    }
  }
}

export async function withFileLock<T>(
  resource: string,
  operation: (resolvedPath: string) => Promise<T>,
  timeoutMs = 30_000,
): Promise<T> {
  const { resolvedPath, release } = await acquireFileLock(resource, timeoutMs);
  try {
    return await operation(resolvedPath);
  } finally {
    await release();
  }
}
