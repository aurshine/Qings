# Qings Repository Guidelines

## Project Overview

Qings is an AI-assisted desktop application for long-form fiction creation, built with Electron, React, and TypeScript. It supports manuscript editing, story planning, project knowledge management, and Agent-assisted creative collaboration. Prioritize author control, manuscript integrity, responsive editing, and coherent project context. Versions `0.x.x` are internal development builds.

## Task Intent & Scope

- Distinguish discussion, research, review, design, implementation, debugging, and release requests. Discussion, research, and review are read-only unless the user asks to record findings or make changes. Implement only within the user's authorized scope.
- In collaborative design, give a clear opinion and distinguish proposals from confirmed decisions. Record each confirmed decision for unimplemented work in the relevant design record under `development/`, including affected examples and verification requirements, before proceeding to the next unresolved functional point. Update `docs/` after implementing and verifying the decision. Do not implement unconfirmed proposals or repeatedly ask whether to continue the discussion. State when the discussion is complete.
- Distinguish the user's intended outcome from their proposed implementation. Challenge questionable assumptions with concrete evidence and alternatives; do not silently substitute your own requirements. If investigation establishes that a requested design is disproportionately costly, architecturally unsound, or difficult to maintain, explain why and pause that implementation until the user confirms proceeding. Do not repeatedly seek confirmation for the same disclosed concern.
- Preserve unrelated changes and existing user work. Do not expand the task into unrelated refactoring, destructive operations, commits, or releases without authorization. Ask only when unresolved ambiguity materially affects the outcome or risk.

## Engineering Principles

- Derive designs from user-observable outcomes, confirmed requirements, relevant failure scenarios, and acceptance criteria rather than preferred technologies.
- Prefer the simplest coherent design that satisfies those requirements. Add complexity only for explicit requirements, observed problems, necessary invariants, or concrete foreseeable extensions. Avoid speculative fallbacks, compatibility layers, defensive abstractions, and special cases for unsupported workflows. Preserve necessary path safety, data integrity, and real failure handling.
- Make foreseeable changes local through clear responsibilities and known variation points. Generalize genuinely shared behavior, not superficial similarities. Keep intentionally fixed protocols, security limits, and business invariants explicit.
- Assign each business rule, configuration value, and authoritative state a single owner. Reuse that authority across callers instead of maintaining competing implementations or independently writable copies.
- In unfamiliar domains and substantial architectural or feature work, investigate authoritative references and relevant mature implementations before selecting a design. Scale research to uncertainty, risk, and complexity. Established local patterns and well-understood changes do not require a new external search. Do not present intuition as established domain expertise or adopt unsuitable references merely to satisfy a process.
- Distinguish observed facts, inferences, assumptions, and design decisions. Validate consequential assumptions early and explain meaningful tradeoffs.

## Development Workflow

- Before development, consult the [development index](docs/development-index.md), then inspect the actual implementation and relevant design documents. Code and verified behavior take precedence over stale documentation about the current system; resolve discrepancies rather than blindly following them.
- Match the workflow to the task: simple changes need focused inspection and verification; substantial features need outcome definition, design, and applicable research; bugs need reproduction or an evidence chain, root-cause and impact analysis, and regression verification. See the relevant section of the [development workflow guide](agent-guides/development-workflow.md) for nontrivial tasks.
- For substantial unfamiliar work without adequate technical references, report the search, unresolved difficulties, and proposed approach; obtain explicit authorization before implementing a complete solution from scratch.
- Before repairing a nontrivial bug, briefly report the evidence, diagnosis, and expected impact. Continue within the authorized scope without waiting for approval merely because the diagnosis was reported. Fix the root cause, not just its symptom.
- For prompt, Skill, tool, or Agent workflow changes, read the [Agent engineering guide](agent-guides/agent-engineering.md). Keep behavioral guidance in prompts, task-specific methods in Skills, operational contracts in tools, and enforcement in runtime code. Evaluate behavior rather than assuming longer prompts improve it.

## Architecture & Boundaries

- Keep main, preload, renderer, and shared code separated. Privileged renderer operations go through the narrow typed preload and trusted IPC boundaries. Renderer code must not use Node APIs directly.
- `src/main/index.ts` assembles startup and shutdown. Desktop infrastructure owns desktop state and security; IPC resolves authorization and adapts service contracts and events to the bridge.
- LLM conversation services receive a project path and event callback; they must not read desktop project state or depend on IPC. Project resources and session persistence must not depend on LLM orchestration.
- Services and features own their public parameter, result, error, and event contracts. Keep SDK objects and storage transactions inside adapters. Use focused feature entry points and shared components/hooks rather than coupling unrelated features.
- For module ownership, entry points, and collaboration details, see the [development index](docs/development-index.md) and [project structure](docs/project-structure.md).

## Implementation Conventions

- Use TypeScript, two-space indentation, single-quoted strings, and surrounding semicolon style; no formatter is configured. Use `PascalCase` for React components and their files, `useCamelCase` for hooks, `camelCase` for functions and variables, and `UPPER_SNAKE_CASE` for constants.
- In UI changes, omit explanatory copy for controls and displayed values, including inline descriptions and hover tooltips, unless explicitly requested. Preserve necessary labels, accessibility names, and actionable status or error feedback.
- Unless explicitly requested, do not maintain backward compatibility with earlier internal implementations, protocols, persistence formats, or structures. Prefer coherent current contracts to legacy shims. This does not authorize silent data loss, unsafe destructive operations, or corruption of existing project resources.
- Preserve renderer URL validation, path containment, and trusted IPC handling. Use the existing `secretStore` abstraction for API keys and ChatGPT login credentials, backed by the project root's plaintext `.llm.yaml` by explicit user choice. Never store credentials in renderer storage or expose ChatGPT tokens through IPC.
- Never commit API keys, `.env*`, user projects, local databases, or generated `out/`, `dist/`, and `node_modules/` content.

## Documentation & Navigation

- Keep `docs/` version-controlled and limited to current architecture, module designs, development navigation, and verification guidance. Keep unimplemented requirements, proposed designs, plans, decision logs, verification records, and archived drafts in ignored `development/`. Keep `CODE_AUDIT.md` untracked. Implemented-system documentation must work without local development material.
- Keep private reference documents for developers and Coding Agents in ignored `local-docs/`. If the directory exists, check `local-docs/README.md` for a local index if present, and read the documents relevant to the task. Repository documents and workflows must work without it. Keep its contents out of version-controlled files unless the user explicitly asks to publish them.
- After changes, review affected index entries, module responsibilities, call flows, public contracts, configuration, and verification commands; update their owning documents and remove obsolete entries. Rename files when responsibilities change and update callers, checks, and index entries together. Do not add empty changelog entries.
- The index locates implementation; `docs/project-structure.md` explains module collaboration and public interfaces; module designs explain detailed behavior; `docs/scripts-guide.md` owns verification commands and coverage. Do not duplicate these sources of truth.
- Follow the [Documentation Guide](agent-guides/documentation.md)
  when creating or updating project documentation.
- Maintain a single authoritative location for each category
  of knowledge.
- Preserve architectural intent, behavioral contracts, and
  important invariants rather than merely restating code.
- Keep implemented behavior separate from proposed designs
  and development history.

## Verification

- Use the [scripts guide](docs/scripts-guide.md#按改动选择验证) to choose focused checks. The repository uses verification scripts, not a unit-test framework or coverage threshold. Add deterministic checks in `scripts/verify-<area>.cjs` when needed.
- For code changes, run `npm run typecheck`, `npm run build`, and relevant focused checks before delivery. For documentation-only changes, verify affected paths, links, and consistency; run code checks only when relevant. Disclose checks that could not be run or were skipped and why.
- Verify observable behavior, relevant failure paths, and important boundaries. Add or update regression checks when appropriate; establish that the check detects the original failure and passes after the fix when feasible.
- Never weaken checks or change expectations to conceal defects. Change expectations only when intended behavior changes, and explain why.

## Delivery & Versioning

- Report achieved behavior, key design and reference rationale, affected scope, verification actually performed, and remaining limitations. Scale detail to the task; never claim unperformed checks or unsupported improvements.
- `package.json`'s `appVersion` is the single source of truth for the application version. Leave npm's `version` field unset in the source manifest and lockfile.
- When preparing an authorized push, review all outgoing commits together. Skip the version bump for documentation-only pushes. For every other push, bump `appVersion` exactly once, regardless of commit count. Use the user-specified version or increment only the patch component.
- Do not bump the version for local edits or individual commits. If the outgoing commits already include the intended bump, reuse it, including when retrying a push.
- Use scoped, imperative Conventional Commits (e.g. `feat(chat): rename sessions`, `fix: prevent tool loops`). Pull requests describe behavior, risk, verification commands, relevant issues, and screenshots or recordings for renderer changes. Call out changes to Agent schemas, preload APIs, persistence formats, and packaging configuration.
