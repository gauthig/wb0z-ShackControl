# Using Google Antigravity (Agents, Skills, Rules & MCP)

This repository includes project-tracked **Google Antigravity** customizations under `.agents/` and `AGENTS.md` so anyone who clones the repo immediately inherits the same hardware protocol knowledge, specialist review agents, and collaborative review workflow.

---

## 1. Tracked `.agents/` Layout

```text
AGENTS.md                                           # Always-on project guide, house style & deploy workflow
.agents/
├── rules/                                          # Glob-triggered hardware protocol byte maps
│   ├── amp-la1k.md                                 #   Auto-loads on server/services/serial.js, etc.
│   ├── flexradio-protocol.md                       #   Auto-loads on server/services/flexradio.js, etc.
│   ├── rotator-erc-mini.md                         #   Auto-loads on server/services/rotator.js, etc.
│   └── tuner-hf-auto.md                            #   Auto-loads on server/services/tuner.js, etc.
├── agents/                                         # Read-only specialist review subagents
│   ├── Senior-Software-Architect.md                #   Principal Software Engineer, Security & Perf Auditor
│   └── Senior-UIUX-Architect.md                    #   Principal UI/UX & WCAG Accessibility Auditor
└── skills/
    └── architecture-ux-review/
        ├── SKILL.md                                #   7-phase collaborative review orchestrator
        └── references/report-template.md           #   Consolidated developer report template
```

- **Protocol Rules (`.agents/rules/*.md`):** Automatically inject authoritative hardware protocol byte maps and firmware quirks whenever an agent reads or edits the matching device service or UI file.
- **Zero Secrets in `.agents/`:** All tracked rules, agent prompts, and skills are secret-free and safe to share publicly.

---

## 2. Running the Specialist Agents & `architecture-ux-review` Skill

The **`architecture-ux-review`** skill orchestrates both specialist subagents through a structured, read-only 7-phase process:

1. **Discovery & Independent Audit (Phases 1–3):** `Senior-Software-Architect` and `Senior-UIUX-Architect` inspect the codebase in parallel from their own specialties, citing `file:line` evidence.
2. **Cross-Discipline Peer Review & Debate (Phases 4–5):** Each architect reviews the other's report, challenges risky or UX-degrading proposals, and works toward consensus.
3. **Moderation & Consolidated Report (Phases 6–7):** The orchestrator verifies Critical/High claims directly against source files and outputs one prioritized, developer-ready improvement report (no application files are edited without your explicit approval).

### Example Prompts in Antigravity
- *"Run `architecture-ux-review` on the whole project."*
- *"Use `architecture-ux-review` to audit the rotator controls and Settings page."*
- *"Have `Senior-Software-Architect` review `server/services/tuner.js`."*

---

## 3. Setting Up the Remote `shackcontrol` MCP Server

The local stdio MCP server (`mcp/index.js`) runs on your **development PC** and connects over the LAN to the live ShackControl production server (e.g., `http://192.168.1.155:3000`) so Antigravity can check live uptime, device state, and logs after deployments.

### Step 1 — Install MCP Dependencies (Dev PC)
```bash
cd mcp
npm install
cd ..
```

### Step 2 — Configure Untracked `.env`
Copy `.env.example` to `.env` in the repository root (gitignored) and enter your remote shack server URL and admin credentials:
```env
SHACK_URL=http://192.168.1.155:3000
SHACK_USER=wb0z
SHACK_PASS=your-admin-password
```
`mcp/index.js` automatically reads `mcp/.env` and repo-root `.env` (without overriding explicit `process.env` variables), so credentials never need to live in `mcp_config.json` or git.

### Step 3 — Register the MCP Server in Your Antigravity Plugin
In `~/.gemini/config/plugins/wb0z-ShackControl-AG/mcp_config.json` (Windows: `%USERPROFILE%\.gemini\config\plugins\wb0z-ShackControl-AG\mcp_config.json`):

```json
{
  "mcpServers": {
    "shackcontrol": {
      "command": "node",
      "args": ["C:\\path\\to\\wb0z-ShackControl-AG\\mcp\\index.js"],
      "env": {}
    }
  }
}
```

### Available MCP Tools

| Tool | Auth Required | Purpose |
| :--- | :--- | :--- |
| `health_check` | LAN-only | Check remote server uptime, PID, and Node.js version |
| `get_status` | LAN + Admin JWT | Server memory usage + live device state snapshot |
| `get_logs` | LAN + Admin JWT | Last N lines (default `100`, max `500`) from the in-memory log ring buffer |
| `get_devices` | JWT | Authenticated live device snapshot (same payload as the dashboard) |
| `restart_server` | LAN + Admin JWT | **DO NOT CALL unless your prod server has an auto-restarting process manager** — exits the server process cleanly. On a Windows Task Scheduler setup without auto-restart, this takes the shack server offline until manually restarted. |

---

## 4. Recommended Two-Machine Dev → Prod Workflow

1. Edit code on your dev PC (never run `npm start` on a dev machine without attached hardware).
2. Run verification checks locally:
   ```bash
   npm run lint
   npm test
   ```
3. Commit and push to GitHub (`git push origin main`).
4. On the shack server PC, run `git pull origin main` and restart the service.
5. In Antigravity, ask the agent to run `health_check`, `get_status`, and `get_logs` via the `shackcontrol` MCP server to confirm the live deployment.
