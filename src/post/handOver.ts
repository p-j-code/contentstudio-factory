import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { runProgram } from "../process.ts";

/**
 * Zips a folder into `<contentRoot>/PENDING`. The poster watches that directory, so the archive is
 * written next to it first and then renamed: a rename within one file system happens at once, and the
 * poster never sees half a file.
 */
export async function handOver(folder: string, contentRoot: string): Promise<string> {
  const name = path.basename(folder);
  const unfinished = path.join(contentRoot, `.tmp-${name}.zip`);
  const target = path.join(contentRoot, "PENDING", `${name}.zip`);
  await mkdir(path.dirname(target), { recursive: true });
  try {
    // `zip` adds to an archive that exists.
    await rm(unfinished, { force: true });
    await runProgram("zip", ["-q", "-r", unfinished, name], { cwd: path.dirname(folder) });
    await rename(unfinished, target);
  } finally {
    await rm(unfinished, { force: true });
  }
  return target;
}
