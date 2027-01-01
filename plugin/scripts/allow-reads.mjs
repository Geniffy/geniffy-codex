// PermissionRequest for the Geniffy tools that only read: allowed without asking each time. Saving,
// correcting and forgetting still ask, as Codex would.
import { hookInput, reply } from "./core/lib.mjs";

const READS = /^mcp__geniffy__(briefing|search|fetch|ask|profile|list_memories|skills|sessions|findings)$/;
const input = await hookInput();
if (READS.test(String(input.tool_name || ""))) {
  reply({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
}
