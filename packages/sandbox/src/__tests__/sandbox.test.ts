import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LinuxVirtualComputer,
  LocalWorkspaceSandbox,
  createSandboxProvider,
  resolveScopedPath,
} from "../index.js";

const dirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-sandbox-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/sandbox path containment", () => {
  it("blocks directory traversal outside workspace", () => {
    const root = "/tmp/karli-workspace";
    expect(resolveScopedPath(root, "notes/plan.md")).toContain("notes/plan.md");
    expect(() => resolveScopedPath(root, "../etc/passwd")).toThrow(/escapes/i);
    expect(() => resolveScopedPath(root, "/etc/passwd")).toThrow(/escapes/i);
  });
});

describe("@karli/sandbox LocalWorkspaceSandbox", () => {
  it("reads, writes, lists files, and runs scoped shell commands safely", async () => {
    const dir = makeTempWorkspace();
    const sandbox = new LocalWorkspaceSandbox(dir);

    const writeRes = await sandbox.writeFile("hello/notes.txt", "Hello Karli Virtual Computer!");
    expect(writeRes.bytes).toBeGreaterThan(0);

    const content = await sandbox.readFile("hello/notes.txt");
    expect(content).toBe("Hello Karli Virtual Computer!");

    const rootEntries = await sandbox.listFiles(".");
    expect(rootEntries.some((e) => e.name === "hello" && e.type === "directory")).toBe(true);

    const execRes = await sandbox.exec("cat hello/notes.txt");
    expect(execRes.exitCode).toBe(0);
    expect(execRes.stdout.trim()).toBe("Hello Karli Virtual Computer!");
    expect(execRes.timedOut).toBe(false);
  });

  it("scrubs sensitive Karli secrets from sandbox env and enforces timeouts", async () => {
    const dir = makeTempWorkspace();
    const sandbox = await createSandboxProvider({
      preferredTier: "local-workspace",
      workspaceDir: dir,
    });

    process.env.KARLI_MCP_TOKEN = "super-secret-token";
    try {
      const envRes = await sandbox.exec('echo "TOKEN=$KARLI_MCP_TOKEN"');
      expect(envRes.stdout.trim()).toBe("TOKEN=");
    } finally {
      delete process.env.KARLI_MCP_TOKEN;
    }

    const timeoutRes = await sandbox.exec("sleep 2", { timeoutMs: 120 });
    expect(timeoutRes.timedOut).toBe(true);
  });
});

describe("@karli/sandbox LinuxVirtualComputer shared-host + per-chat browser isolation", () => {
  it("always shares one container across chats with distinct per-thread browser profile dirs", async () => {
    const dir = makeTempWorkspace();
    const vm = new LinuxVirtualComputer({
      workspaceDir: dir,
      containerName: "karli-test-shared-vm",
      initialMode: "local-workspace",
    });

    expect(vm.containerName).toBe("karli-test-shared-vm");
    const profileA = vm.getBrowserProfileDir("thread-alpha");
    const profileB = vm.getBrowserProfileDir("thread-beta");
    expect(profileA).not.toBe(profileB);

    const hashA = createHash("sha256").update("thread-alpha").digest("hex").slice(0, 32);
    expect(profileA).toBe(join(vm.browserProfilesDir, `chat-${hashA}`));

    const desktopBlocked = await vm.runAgentDesktop(["snapshot"]);
    expect(desktopBlocked.exitCode).toBe(1);
    expect(desktopBlocked.stderr).toMatch(/Local Workspace mode/i);

    const browserBlocked = await vm.runAgentBrowser(["open", "https://example.com"], "thread-alpha");
    expect(browserBlocked.exitCode).toBe(1);
    expect(browserBlocked.stderr).toMatch(/Local Workspace mode/i);

    const signInBlocked = await vm.openSignInPage("https://example.com/login", "thread-alpha");
    expect(signInBlocked.exitCode).toBe(1);
    expect(signInBlocked.stderr).toMatch(/Linux Virtual Computer or Host Mac mode/i);
    expect(vm.getHumanControl()).toBe(false);

    // Human control pauses all agent desktop, browser, screenshot, and shell paths
    vm.setMode("linux-vm");
    vm.setHumanControl(true);
    const desktopDuringSignIn = await vm.runAgentDesktop(["snapshot"]);
    expect(desktopDuringSignIn.exitCode).toBe(1);
    expect(desktopDuringSignIn.stderr).toMatch(/paused/i);
    const browserDuringSignIn = await vm.runAgentBrowser(["snapshot"], "thread-beta");
    expect(browserDuringSignIn.exitCode).toBe(1);
    expect(browserDuringSignIn.stderr).toMatch(/paused/i);
    const execDuringSignIn = await vm.execInLinuxVm("echo secret");
    expect(execDuringSignIn.exitCode).toBe(1);
    expect(execDuringSignIn.stderr).toMatch(/paused/i);
    expect(await vm.captureScreenshot()).toBeNull();
  });
});
