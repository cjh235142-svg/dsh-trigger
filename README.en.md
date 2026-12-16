# dsh-trigger

> English | [中文](README.md)

A **task-style trigger engine** Host plugin for DeepSeek Harness (DSH): run actions in the background when a time, event, variable or probe condition matches — send prompts to a session (reminders / wake-ups), emit events, write variables, or draw random text from a content pool. It also provides filter expressions, task-level delays, execution limits, run records and a Web management UI.

> "Send prompt (reminder)" targets the **task's own session**: the session's agent receives it as a user message and processes it, and the user also sees it in the Web chat UI. It is not an email/phone/system push — for outside notifications, pair it with a mail/Talk bridge or call the relevant tool from the action.

Current version **0.5.0** (rewrite). Not compatible with the old 0.6.2 data: the legacy `~/.dsh/storages/trigger.json` is not migrated.

> The built-in `schedule_*` tools can only send a prompt to a session at a given time. This project is a full background automation engine: multiple trigger types + filters + action chains + variables/pools + probes.

## What it solves

- Remind/recap at 9:00 every day; weekday stand-up prompts.
- Poll a command output or a URL every 5 minutes, notify me when a condition matches, and optionally stop automatically.
- Wait for an event, or for a variable to reach an expected value, then continue.
- Every 2 hours, send a random line drawn from a pool of texts.

## Core concepts

A **task** = trigger (`trigger`) + optional filter expression (`filter`) + optional task-level delay (`delayMs`) + action array (`actions`) + execution limits (`maxPerDay` / `maxTotal`).

| Trigger type | Description |
|---|---|
| `at` | One-shot: absolute `at` (date/time optional, timezone suffix/unix seconds) or relative `relative` (seconds by default, units supported) |
| `after` | One-shot; relative delay. At most one per session (`trigger_delay` is this) |
| `periodic` | Fixed interval, optionally with a random distribution (uniform / normal / exponential) |
| `cron` | 5-field cron (local time zone, no seconds) |
| `event` | Listen to event names (bare name = task's session scope; explicit cross-scope prefixes allowed) |
| `variable` | Listen to variable changes (only triggered by writes inside a task action chain) |
| `keyword` | Trigger when literal keywords appear in visible user/agent text; reasoning is ignored; session tasks only; optional `cooldownTurns` |
| `shell` | Poll a shell command (read-only bwrap sandbox + command whitelist; **not available on Windows**, see below) |
| `web` | Poll an http(s) URL (public GET + URL whitelist + SSRF protection) |

Actions run in order: `sendPrompt` (send a prompt; not supported for global tasks), `sendEvent`, `sentEventPool` (emit a random event), `setVar` (write a variable), `expression` (custom expression); expressions can also call `sendHostEvent` to explicitly emit a Host event to other plugins.

Other concepts:
- **Scope**: current session / `global` / a specific session id; cross-scope reads and writes require user authorization.
- **Variables**: tasks can read them in `filter`/conditions and write them in actions — useful for counters, switches, keeping the last result, etc.
- **Persistent KV**: variables stay in memory; use explicit `storeKey(key, value)` / `readKey(key, default?)` when data must survive a restart, in a namespace separate from variables. Models inspect/maintain it with `trigger_kv`; the Web "Key-value" tab lists, creates, edits and deletes entries (with last-write time).
- **Content pools**: prompt pools (drawn in templates via `promptPool("pool-name")`) and event pools; entries support weights.
- **Run records**: whether each firing executed/was skipped/delayed and why, errors, delivered prompt text. Records are kept for 30 days; task state for 7 days.
- **Plugin interop**: other Host plugins emit `ctx.emit('dsh-trigger.in', { name, data })`; tasks emit `dsh-trigger.out/<name>` via `sendHostEvent(name, data?)`; a read-only `ctx.dshTrigger` service exposes variable/KV reads. See [plugin interop design](docs/backend/插件联动接口设计.md).

## Probes and security model

- **shell probe**: the command never goes through a shell — the plugin parses it into argv; only whitelisted commands are allowed (token-prefix match); it runs inside a read-only bwrap sandbox (tmpfs `/tmp`, separate PID namespace, timeout kills the process group). If the sandbox is unavailable, shell probes are disabled. **Windows has no bwrap sandbox, so shell probes are rejected by creation-time preflight when enabled (fail-closed) — use web probes instead**; everything else (storage, time/event/variable triggers, Web UI) works on Windows.
- **web probe**: GET only, http(s) only; the target must be public (internal hostnames / non-public IP literals are rejected); URL whitelist matches scheme/host/port/path; DNS/SSRF is re-validated on every hop at runtime and redirects are followed manually.
- **Empty whitelist = deny everything** (fail-closed). Configure it via the Web "Security" tab or the `trigger_security` tool.
- **Creation-time runnability preflight**: when creating an enabled shell/web probe, anything that could never run — command not whitelisted, sandbox unavailable, URL permanently blocked by SSRF checks — is rejected immediately with instructions on which whitelist to edit and how. A disabled draft (`available:false`) is not preflighted; it is checked when enabled.
- **Startup restore does not preflight**: tightening the security policy later never makes existing tasks disappear or become unmanageable; at runtime they still fail closed and record `skipped(probe-error)`.

## Installation and enabling

**npm package: `dsh-trigger-task`** (project name dsh-trigger; the Cordis entry id is `dsh-trigger-task` as well, to avoid the existing `dsh-trigger` package/entry on npm). Requires DSH `>=0.2.2-rc.1 <0.4.0` and Node.js `>=24.9.0`.

> ⚠️ **Update dsh-trigger to 0.3.2 or newer BEFORE upgrading DSH.**
> On DSH 0.3.0, versions 0.3.1 and earlier mistake the host's "currently loaded sessions" for all sessions,
> and automatically **delete every session-scoped trigger task** on startup and session unload
> (the whole `sessions/<id>/` directory; `global` tasks are unaffected). There is no auto-recovery.
> Always upgrade the plugin first, then DSH. If DSH is already upgraded, upgrade the plugin before continuing
> and restore `~/.dsh/storages/dsh-trigger/` from a pre-upgrade backup. See [version compatibility](docs/COMPATIBILITY.md).

### Install from npm (recommended)

```bash
dsh plugin --profile web add dsh-trigger-task
```

Or install it from the GUI "Plugins" page by searching for `dsh-trigger-task`, then enable it. Storage stays at `~/.dsh/storages/dsh-trigger/` (independent of the package name).

### Install from source via link (development)

Installed through the profile's `package.json`:

```jsonc
// ~/.dsh/profiles/web/package.json
{
  "dsh": { "profile": { "bundles": [/* ... */, "dsh-trigger-task"] } },
  "dependencies": { "dsh-trigger-task": "link:/path/to/dsh-trigger" }
}
```

On first install, or after a DSH upgrade/reinstall (with a `link:` install, host packages are resolved from the real path; without a repo-local `node_modules` you may see `ERR_MODULE_NOT_FOUND`):

```bash
npm run link-host-deps   # symlink host packages into this repo's node_modules/@deepseek-ai/
```

Then enable `dsh-trigger-task` on the GUI "Plugins" page.

- Host code changes (`src/**`, excluding `src/client/**`): reload the plugin (toggle it off/on on the GUI plugin page) or restart dsh-web.
- Web client changes (`src/client/**`): run `npm run build:client` to rebuild `lib/client.js`, then refresh the browser.
- Configuration (Cordis `Config`): `enabled`, `root` (storage root, default `~/.dsh/storages/dsh-trigger`), `timeZone` (default: host time zone), `maxRounds` (event-chain round limit), `inboxQueueSize`, `calendarRefresh`.

Storage: `~/.dsh/storages/dsh-trigger/` (per-scope task configs, per-day state / run records, pools, security policy, holiday cache).

## Usage

### Model tools (11)

| Tool | Purpose |
|---|---|
| `trigger_create` | Create a task (time / event / variable / keyword / probe trigger) |
| `trigger_delay` | Session-scoped one-shot delayed wake-up (at most one per session; an async wait primitive for the agent, replacing a long shell `sleep`) |
| `trigger_update` | Modify a task (full-replacement semantics; send only the fields to change) |
| `trigger_delete` | Delete a task (`taskId` may be an array for batch delete in one scope) |
| `trigger_get` | List tasks / get task details (including next firing time and run state; `taskId` may be an array for batch lookup) |
| `trigger_record_list` | Query run records (first stop for troubleshooting; filter real vs simulated via `simulated`) |
| `trigger_var` | Variable get / list / set |
| `trigger_pool` | Create/read/update/delete content pools and entries; weighted preview |
| `trigger_security` | View/modify the shell command whitelist, web URL whitelist and fake-ip proxy ranges (single-entry add/remove or full replace) |
| `trigger_help` | Fetch an on-demand topic manual (14 topics + `all`); not resident in context |
| `trigger_simulate` | Simulate one trigger firing (dry-run): runs no command, delivers no prompt, writes no state; records are marked as simulated (top-level `simulated:true`, shown with a "Sim" badge) |

Examples:

```jsonc
// Remind me in 30 minutes
{ "delayMs": 1800000, "prompt": "30 minutes are up — continue." }   // trigger_delay

// Remind me at 9:00 on weekdays
{
  "trigger": { "type": "cron", "expression": "0 9 * * MON-FRI" },
  "actions": [{ "kind": "sendPrompt", "prompt": "Stand-up: {{time.date}} {{time.weekdayName}}" }]
}                                                                     // trigger_create

// Check a service every 60s; notify once when it recovers and stop
{
  "trigger": { "type": "shell", "command": "systemctl is-active my.service",
               "intervalMs": 60000, "condition": "probe.ok == true", "once": true },
  "actions": [{ "kind": "sendPrompt", "prompt": "my.service is back up" }]
}

// Wait for an event / variable change
{ "trigger": { "type": "event", "events": ["mail.received"] } }
{ "trigger": { "type": "variable", "name": "mood" }, "filter": "mood == \"calm\"" }

// Trigger when the user or agent says a keyword (visible text, not reasoning)
{ "trigger": { "type": "keyword", "keywords": ["deploy complete", "DEPLOY_OK"],
               "source": "both" },
  "actions": [{ "kind": "sendPrompt", "prompt": "Deploy keyword detected; continue." }] }

// Every 2 hours, send a random line from a prompt pool
{
  "trigger": { "type": "periodic", "intervalMs": 7200000,
               "random": { "kind": "uniform", "minMs": 5400000, "maxMs": 9000000 } },
  "actions": [{ "kind": "sendPrompt", "prompt": "{{promptPool(\"nudges\")}}" }]
}
```

### Web UI

- **Global page** (dsh-trigger icon in the sidebar): calendar summary, trigger list, run records, variables, sessions (sessions with enabled triggers, archived sessions excluded; click to open that session's trigger page), pools, security (whitelists).
- **Session panel** (⏱ chip in the session header / calendar icon left of the input box): that session's calendar summary, trigger list, variables, run records.
- Create/edit tasks in in-place dialogs; deleting tasks, writing pools, writing security whitelists, and cross-session/global changes require confirmation.
- Pages **do not auto-refresh**: data is loaded on first entry, after a successful UI write, or when you press refresh manually. Changes made by model tools / background execution require a manual refresh.

## Architecture

`entry` (`src/entry/`) assembles the modules below into a Cordis plugin: tool definitions are registered with the host `tools` service, prompt delivery uses the injected `agents/sessions`, and the Web UI is exposed through the Remote API.

### Overview: where the plugin sits in DSH

```mermaid
flowchart LR
  subgraph HOST["DeepSeek Harness host process"]
    AGENTS["agents / sessions<br/>sessions and message delivery"]
    TOOLS["tools service"]
    WEBUI["Web GUI / Remote"]
  end

  subgraph PLUGIN["dsh-trigger Host plugin"]
    TOOLAPI["Tool layer<br/>9 trigger_* tools"]
    UIAPI["Remote API<br/>global page / session panel"]
    INBOX["inbox<br/>global serial FIFO"]
    LIFECYCLE["lifecycle<br/>command pipeline / startup restore"]
    TRIGGERS["Triggers<br/>at / after / periodic / cron<br/>event / variable / shell / web"]
    TIMER["Timer<br/>trigger / delay slots"]
    SECURITY["Security<br/>bwrap sandbox / command and URL whitelists / SSRF"]
    DISPATCH["Dispatch engine<br/>filter → delay → actions → record"]
    EXEC["Action execution<br/>sendPrompt / sendEvent / setVar / pool"]
    STORES["Storage layer<br/>config / state / run / pool"]
  end

  subgraph DISK["~/.dsh/storages/dsh-trigger/"]
    DATA[("tasks / state / runs / pools")]
    POLICY[("security.json / calendar cache")]
  end

  AGENTS --> TOOLAPI
  WEBUI --> UIAPI
  TOOLAPI --> INBOX
  UIAPI --> INBOX
  UIAPI --> STORES
  INBOX -->|"command: create / update / delete / variables"| LIFECYCLE
  INBOX -->|"trigger: timer / event / probe / delayed wake-up"| DISPATCH
  LIFECYCLE --> STORES
  LIFECYCLE --> TRIGGERS
  TRIGGERS --> TIMER
  TRIGGERS -->|"shell / web probes"| SECURITY
  TRIGGERS -->|"sendTrigger"| INBOX
  DISPATCH --> TIMER
  DISPATCH --> EXEC
  EXEC -->|"sendPrompt delivery"| AGENTS
  EXEC -->|"sendEvent (derived events)"| INBOX
  EXEC --> STORES
  STORES --> DATA
  SECURITY --> POLICY
```

### Execution chain of one firing

```mermaid
sequenceDiagram
  autonumber
  participant T as Trigger
  participant I as inbox
  participant D as Dispatcher
  participant E as Action execution
  participant S as Storage
  participant H as Host session

  T->>I: post({opt:"trigger", taskId, vars})
  I->>D: handleTrigger (serial, one at a time)
  D->>S: load task / vars / state, check taskVersion
  alt filter does not pass
    D->>S: record skipped (with reason)
  else passes
    opt task has delayMs
      D->>D: re-check filter after the delay
    end
    D->>E: run actions in order
    E->>H: sendPrompt → session receives a ⏱ trigger message
    E->>I: sendEvent → derived event (dispatched again, with a round limit)
    E->>S: write variables / write executed record
  end
```

**Key points**: every trigger signal (timer, event, probe hit, delayed wake-up) funnels into the `inbox` `trigger` channel and is processed serially by the dispatcher; every write operation (tools, Web UI) goes through the `inbox` `command` channel, which is mutually exclusive with dispatch, so state is never rewritten concurrently. Probes run in `security` (shell inside the bwrap sandbox, web as a public GET) and are gated by the whitelists stored in `security.json`.

## Repository layout

```text
src/
  entry/          Host entry (Cordis plugin, assembly, config, delivery)
  core/           Foundations: clock, errors, paths, JSON, atomic writes, snapshots
  contracts/      Cross-module contracts (constants, message/interface typedefs)
  timer/          Timer (min-heap + two slots + guard rails)
  expression/     Filter/action expression engine (tokenizer/parser/evaluator/template)
  task-model/     Task model and config envelope
  config-store/ state-store/ run-store/   Task config, per-day state, run-record storage
  trigger-core/   Trigger manager and shared scheduling helpers
  trigger-time/   Time triggers (at/after/periodic/cron)
  trigger-event/  Event/variable triggers
  trigger-keyword/ Session-text keyword trigger
  trigger-probe/  shell/web probe triggers (polling, conditions, normalization)
  security/       bwrap sandbox, command/URL whitelists, SSRF, policy storage
  dispatch/       Dispatch engine (filter → delay → actions → record)
  action-exec/    Action execution (expression evaluation, variable writes, delivery)
  lifecycle/      Create/update/delete command pipeline, startup restore, session cleanup
  inbox/          Serial message queue
  tools/          9 trigger_* model tools and authorization rules
  ui-api/         Web Remote API (global page / session panel data)
  client/         Web client (React; build artifact lib/client.js)
docs/             Backend/frontend design documents
test/             Unit/integration tests (node:test)
scripts/          Client build, host dependency symlinks, smoke scripts
bench/            Benchmarks / stress tests
```

## Development and testing

Requires Node.js >= 24.9.0.

```bash
npm test             # full test suite (node:test; offline: no real commands/network)
npm run check        # node --check syntax check over all source files
npm run build:client # rebuild the Web client artifact lib/client.js
npm run link-host-deps
npm run bench        # benchmarks
npm run stress       # stress tests
```

Tests use in-memory fakes and injected stubs (fake spawn/dns/http, fake clock, fake timer) and do not depend on external services.

## Known limitations

- Probe DNS resolution results and per-hop redirect checks can only be validated at runtime (they cannot be known at creation time); `cwd` existence/is-a-directory is also checked at runtime.
- cron supports 5 fields only (no seconds, no `@reboot`, `?`, `L W #`).
- One-shot triggers missed while the process is down are not replayed; `after` tasks restart their relative countdown after a restart.
- At most one `after` task per session; global tasks cannot send prompts.
- Web pages do not auto-refresh (see above).
- Old 0.6.2 data is not migrated.

## Collaboration and disclaimer

This project was created through **collaboration between the author and DeepSeek V4.1 Flash**:

- **Author**: overall requirements and architecture design (feature trade-offs, module decomposition, behavioral contracts, acceptance).
- **DeepSeek V4.1 Flash**: wrote all of the code (both Host-side and Web client), and added tests and documentation following the design.
- **No line-by-line human code audit was performed.** Passing tests are not a security audit. For security-sensitive capabilities such as shell execution, URL access, whitelists and sandboxing, please evaluate and independently audit before using in production.
- The project is provided "as is" under the MIT license, without any express or implied warranty; use at your own risk.

## Docs and license

- **User guide**: [docs/usage/](https://github.com/cjh235142-svg/dsh-trigger/blob/main/docs/usage/README.md) — user-oriented quick start, scenario tutorials, glossary, plus trigger types, filter/action expressions, scopes and session variables, probes and security, pools/records/Web UI, and the tool reference.
- **Version compatibility**: [docs/COMPATIBILITY.md](https://github.com/cjh235142-svg/dsh-trigger/blob/main/docs/COMPATIBILITY.md) — plugin ↔ DSH version matrix, upgrade and re-verification steps.
- Backend design: `docs/backend/`; frontend design: `docs/frontend/`; implementation notes: `notes/` (local working notes, not committed).
- License: MIT (see `package.json`).
