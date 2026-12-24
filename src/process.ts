import { execFile } from "node:child_process";

/** Run a program and return its output. The error message carries the end of what it printed. */
export function runProgram(
  command: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd: options.cwd, timeout: options.timeoutMs ?? 10 * 60_000, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (!err) return resolve({ stdout, stderr });
        const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
        reject(
          new Error(missing ? `${command} is not installed` : `${command} failed: ${stderr.trim().slice(-600) || err.message}`),
        );
      },
    );
  });
}
export type RunProgram = typeof runProgram;
