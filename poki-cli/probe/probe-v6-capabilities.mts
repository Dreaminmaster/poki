import net from "node:net";
import os from "node:os";
import path from "node:path";
import { writeFileSync } from "node:fs";

const socketPath = path.join(os.homedir(), "Library", "Caches", "pi-computer-use", "bridge.sock");

function sendRaw(payload: Record<string, unknown>): Promise<any> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let buf = "";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Timeout on ${payload.cmd}`));
    }, 5000);
    socket.on("connect", () => socket.write(JSON.stringify(payload) + "\n"));
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const idx = buf.indexOf("\n");
      if (idx >= 0) {
        clearTimeout(timer);
        socket.end();
        resolve(JSON.parse(buf.slice(0, idx)));
      }
    });
    socket.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  const diagnostics = await sendRaw({ id: "cap_1", cmd: "diagnostics" });
  const permissions = await sendRaw({ id: "cap_2", cmd: "checkPermissions" });
  const glowProbe = await sendRaw({ id: "cap_3", cmd: "setActivityGlow", active: false });

  const result = {
    probe: "v6_helper_capabilities_readonly",
    timestamp: new Date().toISOString(),
    helperAppBundle: "~/Applications/pi-computer-use.app",
    protocolVersion: diagnostics?.result?.protocolVersion ?? null,
    architectureVersion: diagnostics?.result?.architectureVersion ?? null,
    permissions: {
      accessibility: permissions?.result?.accessibility ?? null,
      screenRecording: permissions?.result?.screenRecording ?? null,
      screenRecordingCapturable: permissions?.result?.screenRecordingCapturable ?? null,
    },
    switches: {
      ghostCursorOverlay: {
        supportedInV6: true,
        toggleMechanism: "Per-request boolean 'cursorOverlay' on act/actBatch (defaults to true in bridge.swift); configured via PI_COMPUTER_USE_CURSOR_OVERLAY=0/1 or cursor_overlay in config; suppressed when headless=true.",
      },
      activityGlow: {
        supportedInV6: Boolean(glowProbe?.ok),
        liveProbeResponse: glowProbe,
        upstreamRequirement: "setActivityGlow and ActivityGlowController were introduced in protocol v7 (main@67e9e2f). Enabling screen-edge glow without overwriting the existing signed helper app requires installing a separate helper bundle with a distinct CFBundleIdentifier and granting Accessibility and Screen Recording permissions to it.",
      },
    },
  };

  const outPath = path.resolve("results/v6-capabilities.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error("CAPABILITY PROBE FAILED:", err);
  process.exit(1);
});
