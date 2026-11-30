# Skills over MCP: Teaching Agents Your Workflow

![Skills over MCP: Teaching Agents Your Workflow](./cover.svg)

On November 24, 2026 — one day before the Model Context Protocol turned two — Anthropic announced the biggest change to MCP since the protocol went stateless in July. Servers can now ship skills alongside their tools, run long work in the background, and ask the user a question in the middle of a call. Skills over MCP is in public beta, Tasks and Elicitation are generally available, and File Uploads is rolling out soon.

The scale behind it: over 700 million monthly MCP SDK downloads and over 10,000 connectors for Claude, per Anthropic; more than 5 billion total SDK downloads, per the MCP project's birthday post; and 71,405 active servers in the official registry as of November 24, 2026. MCP is now the default way agents reach tools and data.

## MCP in one paragraph

MCP launched on November 25, 2024, as Anthropic's open standard for connecting AI applications to the systems where data lives: a server exposes tools the model can call, resources it can read, and prompts it can use, over JSON-RPC. It moved under the Agentic AI Foundation in December 2025, and the current revision is 2026-07-28, the stateless release. The spec is versioned by date — there is no MCP 2.0 — and it grows by extension between releases: Skills (SEP-2640) and Tasks (SEP-2663) are now Final extensions, and a client opts in to each through its capabilities, so a server can adopt one without the others. The next full spec release is planned for March 2027.

## Skills over MCP: the know-how rides with the connector

Until this week, an MCP server mostly advertised tool names and JSON schemas — what it can call, not how your team runs a twelve-step workflow with guardrails and account-specific rules. Skills over MCP closes that gap: a server can publish Agent Skills next to its tools, loaded only when needed.

A skill is a directory with a `SKILL.md` file and optional supporting files, with at least a name and a description in the frontmatter. The server exposes every file as an MCP resource under a `skill://` URI, and the last path segment must equal the skill name. To offer skills, a server declares the `resources` capability and the `io.modelcontextprotocol/skills` extension in `server/discover`, and implements `skills/list` and `skills/get`; each list entry carries the skill URI, its frontmatter, and a manifest of every file with its SHA-256 digest and size — a changed manifest revokes any stored approval. Because the skill lives on the server, it updates when the server does, and users install nothing separately.

Anthropic names Shopify, HubSpot, and Atlassian as early partners. In Claude Code, a server's skill appears in the slash menu as `server:skill` — `docs:pdf`, for example — starting with version 2.1.331. Skills over MCP is in public beta: on by default for Pro, Max, and Ultra, available to Team once an admin enables it, coming soon to Enterprise. The extension is Final; beta describes Claude's support, not the spec text.

The limits matter most if you already write local skills. A server-supplied skill gets no `allowed-tools`, `model`, or `hooks` frontmatter, no inline `!` shell-command injection, no `@` file references, and no `${CLAUDE_PROJECT_DIR}` substitution. Keep each skill within 512 files and 16 MiB, and note Claude Code shows at most 100 skills per server. Treat skill content as untrusted input — a skill can direct the agent to run code, so add only servers you trust.

## Tasks: long work stops blocking the chat

Early MCP assumed every tool call finished in seconds. Tasks turn a slow call into a handle: the client declares the tasks extension with each `tools/call`, and the server answers either with the normal result or with a `CreateTaskResult` — `resultType` set to `task`, a `taskId`, a status, timestamps, a `ttlMs`, and an optional `pollIntervalMs`. A server must not return a task to a request that did not declare the extension.

A task is always in one of five states: `working`, `input_required`, `completed`, `failed`, or `cancelled`, and cancelling is cooperative. Tasks are pull, not push: the client polls `tasks/get` at the server's suggested interval — Claude Code clamps it between 250 and 30,000 milliseconds, defaulting to 2,000 — and ignores the optional `notifications/tasks` push. Keep finished results for at least an hour, since a user can exit and resume later. A one-shot `claude -p` run gets no tasks.

Anthropic's example is ZoomInfo, running deeper account and contact research that previously took several prompts. The rule: add Tasks if a tool routinely runs more than about 30 seconds.

## Elicitation: the server asks instead of guessing

Elicitation is the mirror image of Tasks: where Tasks handle time, Elicitation handles a decision. The server stops mid-call and asks the user, through a form or a link, then continues. Form mode takes structured answers against a flat JSON schema; URL mode sends the user to a link for anything that must not pass through the client, such as a sign-in or a payment. In the 2026-07-28 revision the question travels as a Multi Round-Trip Request: the server returns an `InputRequiredResult`, and the client retries with the answers. The user can accept, decline, or cancel, and the server must handle all three.

The launch examples guard money or data: Supabase confirms costs before a paid project or destructive SQL, Railway asks before removing a service, and GitHub has users type a repository's name before an agent deletes it — harder to approve on autopilot than a yes button. One hard rule: the spec says servers must not use form mode for passwords, API keys, access tokens, or payment credentials. Those go through URL mode.

## The four features at a glance

| Feature | What it does | Status on Nov 27, 2026 | Use it when |
|---|---|---|---|
| Skills over MCP | Server ships `SKILL.md` playbooks with its tools; loaded only when needed | Protocol Final (SEP-2640); public beta in Claude | Users keep getting a multi-step workflow wrong |
| Tasks | A slow tool call becomes a handle the client polls | Protocol Final (SEP-2663); generally available in Claude | A tool runs longer than about 30 seconds |
| Elicitation | Server pauses to ask, by form or by URL, then continues | Core spec feature; generally available in Claude | An action is destructive or costs money |
| File Uploads | Files travel out of band, not through the context window | Experimental extension, not a SEP; rolling out soon | A tool needs a PDF, spreadsheet, or image |

![One tool call, three new paths](./mcp-tool-call.svg)

File Uploads is the weakest of the four. Bytes travel out of band and the call is retried, so they never enter the context window — but the extension is experimental, not a SEP, and its shape can still change. Building on it means the `x-mcp-file` marker, revision 2026-07-28 over Streamable HTTP, a Connectors Directory listing, and Anthropic-approved file hosts; SDK v1.32.2 supports neither uploads nor downloads. Keep it behind a flag.

## The security week nobody should skip

The same week showed the ecosystem responding like a mature one. Between November 22 and 27, the official MCP Registry shipped v1.8.12 to v1.8.21: packages are checked against OSV malware records on publish and daily, remote URLs pointing at loopback, private, or link-local hosts are rejected, and records get size limits. Run your `server.json` through the registry's `/validate` endpoint before publishing.

The Inspector team published advisory GHSA-3xgv-mvj6-g78r on November 18, rated moderate at 6.5: upgrade `@modelcontextprotocol/inspector` to 2.16.0 (1.0.6 on the v1 line) before connecting it to a server you do not run. On November 17, `agent-framework` 1.26.1 and 1.26.2 were uploaded to PyPI without authorization (PYSEC-2026-4388). Inspector 2.17.0, shipped November 27, adds support for the Events extension, SEP-3415, now Final.

The checklist: treat skill content as untrusted; approve skills per version; cap concurrent Tasks per user; log Elicitation prompts; scan uploads before parsers touch them; never ask for a secret in form mode; pin SDK versions in CI — the spec moves again in March 2027.

## What to do this week

Claude Code users: update to v2.1.331 or later, type `/`, and look for `server:skill` entries. Delete local skills that duplicate a server's skill — two copies drift apart, and the server's copy updates with its tools. Decide how skills get approved before connecting a new server, and run long jobs in an interactive session; `claude -p` gets neither tasks nor skills. Server authors: ship one skill for the workflow users get wrong most, declare the extension and the `resources` capability, serve `skills/list` and `skills/get`, return a `CreateTaskResult` only when the request declares the extension, and put Elicitation in front of every destructive or costly tool, bound to the exact object.

## Conclusion

MCP's second year was the year of the builder — Blender, DaVinci Resolve, ROS robots, NASA data, and India's statistics ministry all became MCP servers. The November 24 update does not change what MCP is; it changes what a server can be: a colleague that knows the workflow, can take a long job away and come back with it, and knows when to stop and ask. Build against the spec, plan rollout against the client, and treat every skill, task, and question from a server with the same suspicion as any other input from the network. The knowledge is now portable. The trust decision still belongs to you.

## Sources and dates

- Anthropic, "MCP servers can now ship skills, run tasks, and more with Claude", Nov 24, 2026: https://claude.com/resources/articles/skills-over-mcp-tasks-and-more?ref=explainx
- MCP Blog, "Two Years of MCP Builders", by David Soria Parra and Den Delimarsky, Nov 24, 2026: https://blog.modelcontextprotocol.io/posts/mcp-turns-two/?ref=explainx
- Matthew Wong, "Skills over MCP, Tasks and Elicitation: MCP Update, Nov 2026", statuses checked against primary sources Nov 27, 2026: https://www.matthewswong.com/en/blog/skills-over-mcp-tasks-elicitation-file-uploads/
- explainx.ai, "MCP: 700M Monthly Downloads, Skills over MCP (Nov 2026)": https://explainx.ai/blog/anthropic-mcp-700-million-downloads-skills-over-mcp-tasks-november-2026
- Aiinity, "State of the MCP Registry, November 2026", data updated Nov 24, 2026: https://www.aiinity.com/research/mcp-registry-census-2026-11
- DEV, "Claude Code 2.1.332 Lets MCP Servers Ship Their Own Skills", Nov 25, 2026: https://dev.to/raxxostudios/claude-code-21332-lets-mcp-servers-ship-their-own-skills-26gg
- Pandromeda, "Claude Code Update: What's New This Week (Nov 19–25)": https://pandromeda.com/software/whats-new-in-claude-code-this-week-nov-19-25-2026
- 7Maps news, "MCP and agent tooling, in brief", Nov 27, 2026: https://7it.co.il/7maps/news/
