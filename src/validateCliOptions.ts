import { CLIError } from "./CLIError";

interface CliOptions {
  allProfiles?: boolean;
  configure?: boolean;
  credentialProcess?: boolean;
  forceRefresh?: boolean;
  listRoles?: boolean;
}

export function validateCliOptions(options: CliOptions): void {
  if (options.listRoles) {
    const conflicts = {
      "--all-profiles": options.allProfiles,
      "--configure": options.configure,
      "--credential-process": options.credentialProcess,
      "--force-refresh": options.forceRefresh,
    };
    for (const [flag, enabled] of Object.entries(conflicts)) {
      if (enabled)
        throw new CLIError(`--list-roles cannot be used with ${flag}.`);
    }
  }

  if (options.allProfiles && options.credentialProcess) {
    throw new CLIError(
      "--credential-process cannot be used with --all-profiles.",
    );
  }

  if (options.configure && options.credentialProcess) {
    throw new CLIError("--credential-process cannot be used with --configure.");
  }
}
