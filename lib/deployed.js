// The commit the deploy marker says is serving. deploy/cron.sh rewrites
// .deploy-marker.json on every run: while a deploy is in progress the old
// head is still the serving one; once done, the new head is. Anything
// missing or malformed reads as "" (unknown), never a guess.
import fs from "node:fs";
import path from "node:path";

export function deployedHead(rootDir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(rootDir, ".deploy-marker.json"), "utf8"));
    const sha = (m.state === "done" && m.newHead) || m.oldHead || "";
    return /^[0-9a-f]{40}$/.test(sha) ? sha : "";
  } catch {
    return "";
  }
}
