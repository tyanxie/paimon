// 只读 Git 元信息，禁止扫描工作区文件
import { execFile, execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { promisify } from "node:util";
import type { GitWorktreeItem, GitWorktreesResult } from "../protocol/types";
import { normalizeCwd } from "../protocol/workspace";

const execGit = promisify(execFile);
const options = { encoding: "utf8", timeout: 2000 } as const;
const inspectArgs = [
  "--no-optional-locks",
  "rev-parse",
  "--show-toplevel",
  "--git-common-dir",
  "--git-dir",
  "HEAD",
  "--abbrev-ref",
  "HEAD",
];

interface GitDirectoryInfo {
  gitBranch: string | null;
  gitRepoId: string | null;
  gitRepoName: string | null;
  gitWorktree: string | null;
}

const empty: GitDirectoryInfo = {
  gitBranch: null,
  gitRepoId: null,
  gitRepoName: null,
  gitWorktree: null,
};

function detachedHead(sha: string) {
  return /^[0-9a-f]{7,}$/i.test(sha) ? `HEAD@${sha.slice(0, 7)}` : "HEAD";
}

function repoName(commonDir: string): string {
  const name = basename(commonDir);
  return name === ".git"
    ? basename(dirname(commonDir)) || commonDir
    : name || commonDir;
}

function parseDirectory(cwd: string, output: string): GitDirectoryInfo {
  const [root, common, gitDir, sha, branch] = output.trimEnd().split(/\r?\n/);
  if (!root || !common || !gitDir || !sha || !branch) return empty;
  const gitRepoId = realpathSync(resolve(cwd, common));
  return {
    gitBranch: branch === "HEAD" ? detachedHead(sha) : branch,
    gitRepoId,
    gitRepoName: repoName(gitRepoId),
    gitWorktree:
      realpathSync(resolve(cwd, gitDir)) === gitRepoId ? null : basename(root),
  };
}

/** 首次注册要先于事件转发，只有首次进入目录时同步读取一次 */
export function initialGitDirectory(cwd: string): GitDirectoryInfo {
  try {
    const output = execFileSync("git", inspectArgs, {
      ...options,
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return parseDirectory(cwd, output);
  } catch {
    return empty;
  }
}

export async function inspectGitDirectory(
  cwd: string,
): Promise<GitDirectoryInfo> {
  try {
    const { stdout } = await execGit("git", inspectArgs, { ...options, cwd });
    return parseDirectory(cwd, stdout);
  } catch {
    return empty;
  }
}

/** Edge 只需仓库标识和 worktree 列表，不必另外探测当前分支 */
export async function listGitWorktrees(
  cwd: string,
): Promise<GitWorktreesResult> {
  let repoId: string;
  try {
    const { stdout } = await execGit(
      "git",
      ["--no-optional-locks", "rev-parse", "--git-common-dir"],
      { ...options, cwd },
    );
    repoId = await realpath(resolve(cwd, stdout.trimEnd()));
  } catch {
    return { repoId: null, repoName: null, worktrees: [] };
  }

  const worktrees: GitWorktreeItem[] = [];
  const result = { repoId, repoName: repoName(repoId), worktrees };
  let output: string;
  try {
    // NUL 分隔避免 Git 转义中文路径或路径中的换行符
    const { stdout } = await execGit(
      "git",
      ["--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { ...options, cwd },
    );
    output = stdout;
  } catch {
    return result;
  }

  for (const block of output.split("\0\0")) {
    const fields = block.split("\0");
    const path = fields[0];
    if (
      !path.startsWith("worktree ") ||
      fields.some((field) => field === "bare" || field.startsWith("prunable"))
    )
      continue;
    const resolved = await realpath(path.slice("worktree ".length)).catch(
      () => null,
    );
    if (!resolved) continue;
    const branch = fields.find((field) => field.startsWith("branch "));
    const head = fields.find((field) => field.startsWith("HEAD "));
    worktrees.push({
      path: normalizeCwd(resolved),
      name: basename(resolved) || resolved,
      branch: branch
        ? branch.slice(7).replace(/^refs\/heads\//, "")
        : fields.includes("detached")
          ? detachedHead(head?.slice(5) ?? "")
          : null,
      isMain: worktrees.length === 0,
    });
  }
  return result;
}
