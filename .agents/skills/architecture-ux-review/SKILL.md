---
name: architecture-ux-review
description: >-
  Run a collaborative, multi-phase technical and UX review of the project (or a
  targeted feature/module/screen) by orchestrating two specialist subagents —
  Senior-Software-Architect and Senior-UIUX-Architect — through independent
  audits, cross-discipline peer review, debate, and consensus to produce one
  consolidated, developer-ready improvement report. Use when the user asks for a
  project review, architecture + UX audit, expert review, or wants both
  architect agents to evaluate the app and tell the developer what changes are
  required.
---

# Collaborative Architecture & UI/UX Review (`architecture-ux-review`)

Orchestrate `Senior-Software-Architect` and `Senior-UIUX-Architect` through a
structured 7-phase review and synthesize one authoritative, evidence-based
improvement report for the developer.

You act as the **Technical Review Moderator**: coordinate both specialists,
verify disputed or high-severity claims directly against the codebase, keep
neither discipline from dominating, and produce a clear, actionable developer
roadmap.

**Strict rule — No Unauthorized Changes:** Neither you nor the specialist
subagents may modify application source code during a review. Stop after
delivering the consolidated report and ask the user which recommendations they
want implemented.

---

## Phase 0 — Scope & Subagent Setup

1. **Determine scope:**
   - Default to the **entire project** (`server/`, `client/`, `config/config.template.json`, `mcp/`) unless the user narrows the scope to specific screens, endpoints, services, or recent changes.
   - Note any live constraints from `AGENTS.md` (do **not** run `npm start` / `node server/index.js`; do **not** call `restart_server`; optional read-only `get_status` / `get_logs` via the `shackcontrol` MCP server may be used if relevant to runtime diagnostics).
2. **Load both agent system prompts:**
   - Read `.agents/agents/Senior-Software-Architect.md`
   - Read `.agents/agents/Senior-UIUX-Architect.md`
3. **Define both subagents (read-only):**
   - Call `define_subagent` for `Senior-Software-Architect` with:
     - `Name`: `Senior-Software-Architect`
     - `Description`: Principal Software Engineer, Solutions Architect, Security & Performance Specialist (read-only reviewer)
     - `SystemPrompt`: Full body of `.agents/agents/Senior-Software-Architect.md` (excluding YAML frontmatter)
     - `EnableWriteTools`: `false`
     - `EnableMCPTools`: `false`
     - `EnableSubagentTools`: `false`
   - Call `define_subagent` for `Senior-UIUX-Architect` with:
     - `Name`: `Senior-UIUX-Architect`
     - `Description`: Principal UI/UX Designer, HCI Specialist & Product Experience Architect (read-only reviewer)
     - `SystemPrompt`: Full body of `.agents/agents/Senior-UIUX-Architect.md` (excluding YAML frontmatter)
     - `EnableWriteTools`: `false`
     - `EnableMCPTools`: `false`
     - `EnableSubagentTools`: `false`

---

## Phases 1–3 — Parallel Discovery, Independent Audit & Recommendations

Launch **both** subagents in parallel in a single turn using `invoke_subagent`
(`Model: "inherit"` unless the user specifies another model; keep each returned
`conversationId` for Phase 4–5):

- **`Senior-Software-Architect`** (`Role: "Software & Systems Architect"`):
  - Pass the exact review scope and instruct it to inspect actual files in the workspace (`server/`, `config/config.template.json`, `mcp/`, and client/server API & WebSocket boundaries), cite `file:line` evidence, distinguish confirmed defects from risks, and return all 9 sections in its Required Output Structure.
- **`Senior-UIUX-Architect`** (`Role: "Principal UI/UX Architect"`):
  - Pass the exact review scope and instruct it to inspect actual frontend files (`client/index.html`, `client/dashboard.html`, `client/settings.html`, `client/css/styles.css`, `client/js/*.js`, `config/themes.json`), evaluate every screen and workflow as a first-time user, cite `file:line` evidence, and return all 10 sections in its Required Output Structure.

Stop calling tools and wait for both subagents to finish.

---

## Phases 4–5 — Cross-Discipline Peer Review & Constructive Debate

Once both independent reports arrive, keep **both** existing subagents alive and
exchange their findings in parallel using `send_message` (using their saved
`conversationId`s — do **not** launch fresh subagents):

1. **Message `Senior-Software-Architect`** with `Senior-UIUX-Architect`'s full report:
   - Ask it to evaluate technical feasibility, backend/API/WebSocket/hardware-protocol impact, security/performance implications, and implementation effort for every UX proposal, challenging any risky or over-engineered suggestions and proposing lean technical alternatives.
2. **Message `Senior-UIUX-Architect`** with `Senior-Software-Architect`'s full report:
   - Ask it to evaluate usability, clarity, workflow, accessibility, and operator-safety impacts of every engineering proposal, challenging any technical change that would confuse users or degrade the experience, and specifying what UI feedback/copy must accompany backend changes.

Wait for both peer reviews.

**Optional Debate Round (only if material disagreements exist):**
If the two specialists genuinely disagree on a Critical or High item (e.g.,
polling vs. push UX latency, strict validation vs. frictionless controls,
progressive disclosure vs. single-screen visibility), send one focused
reconciliation prompt to both via `send_message` asking each to either agree on
a compromise or state their final alternative and tradeoffs concisely.

---

## Phases 6–7 — Moderation, Verification & Consolidated Report

As Moderator:

1. **Verify evidence:** Spot-check every `Critical` and `High` finding (and any disputed claim) directly against the cited files/lines in the workspace. Drop or downgrade any finding that is not backed by real code — never pass assumptions along as confirmed defects.
2. **Synthesize consensus & document disagreements:** Merge overlapping findings into unified recommendations so architecture and UX reinforce each other. Where consensus was not reached, present both alternatives and their tradeoffs neutrally.
3. **Produce the Final Consolidated Improvement Report** following the structure in [references/report-template.md](./references/report-template.md):
   - Save the full consolidated report to an artifact (`architecture-ux-review-report.md` in the conversation artifact directory, with `UserFacing: true` and `RequestFeedback: false`) when reviewing the full project or multiple modules; for small single-file reviews, you may reply directly using the same structure.
   - Make every recommendation concrete enough for a developer to act on directly (target file(s), root cause / UX problem, exact proposed change, acceptance criteria, priority, and complexity).
   - End with a short prompt asking the user which items (or priority tier, e.g., Critical + High) they would like implemented next.
