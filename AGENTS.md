# Repository Guidelines

## Project Index Workflow

- Before each development task, consult the [Development Index](#development-index), then read the actual implementation. Consult the [project structure](docs/project-structure.md) for module collaboration and interface details. Correct the guides when the implementation differs.
- After each development task, review and update the index to reflect any changed paths, responsibilities, call flows, public contracts, configuration, or verification commands. Remove obsolete entries when moving or deleting code. If none of these changed, verify that the relevant entries remain accurate; do not add empty changelog entries.
- Keep the index focused on current entry points and verification. Record module ownership, call flows, and public interfaces in the project structure, and put detailed behavior in the corresponding module design.
- Keep `docs/` eligible for Git and limited to architecture and module designs that reflect the implemented system. Store design documents for unimplemented requirements in ignored `development/`, along with requirements, implementation plans, decision logs, verification records, and archived drafts. Once a design is implemented, update the relevant `docs/` pages to match the implementation. Keep `CODE_AUDIT.md` untracked. Current design documents must be usable in a checkout that lacks local development material.

## Outcome-Driven Design & Research

- Do not assume users are professional developers or that their proposed technical designs are sound. Distinguish the intended outcome from the requested implementation; when a proposal appears unreasonable, question its assumptions and clarify the user's actual purpose and reasons. Explain the concrete problems and tradeoffs with evidence, and recommend a more appropriate approach that serves the same goal. Challenge the design respectfully rather than the user's competence, and do not silently replace the user's requirements with your own preferences.
- You may decline a development request when investigation shows that the change is unreasonable, its implementation complexity is disproportionate to its benefit, it conflicts with the current architecture, it requires extensive special-case handling, or it would be difficult to maintain. Support the decision with concrete project evidence rather than personal preference or complexity alone. Explain why you decline, the difficulties and consequences of implementing it, and a simpler alternative where available. Pause implementation of the declined request until the user explicitly insists on proceeding after receiving that explanation; then implement within the confirmed scope and report the remaining tradeoffs. Do not repeatedly seek confirmation for the same disclosed concerns.
- For each new development or optimization request, first define the intended user-observable outcome, acceptance criteria, relevant failure scenarios, and verification approach. Derive the design from these outcomes rather than starting with a preferred implementation.
- Prefer the simplest design that meets the outcome. When a simple design already reaches roughly 80–90 points of the intended quality, stop there; do not pursue a 95–100 point design that costs markedly more complexity, abstraction, or edge-case machinery unless the remaining gap covers a stated requirement or a real failure mode. Say which quality was traded away and why when choosing the simpler design.
- Use one coherent solution for supported normal workflows. Preserve normal functionality, but do not add special cases, fallback mechanisms, or defensive abstractions merely to accommodate hypothetical unusual user operations. Expand the design only for an explicit requirement or a demonstrated problem affecting normal use; necessary path safety, data integrity, and real I/O failure handling still apply. During design discussions, give a clear opinion and discuss tradeoffs; do not turn unconfirmed suggestions into design decisions or implementation work.
- During an ongoing design discussion, synchronize each confirmed decision into the owning design document, including affected examples and verification requirements, before moving to the next point. Continue to the next unresolved functional point without asking whether to continue; explicitly say when discussion is complete. Keep unconfirmed proposals out of the design contract.
- Follow this sequence: clarify outcomes and constraints, read the relevant project implementation, research credible references, compare applicable approaches, then implement and verify. Respect existing module boundaries when adapting external designs.
- Do not develop a complete feature from scratch without a relevant open-source implementation as a reference. Treat finding an applicable reference as the expected path for virtually every feature request. Before designing new features, architectural changes, or solutions in unfamiliar technical areas, search for high-quality open-source implementations and authoritative documentation, read the relevant source, and explain which design or implementation ideas apply and how they fit the current architecture. Simple changes following an established project pattern and clearly diagnosed local fixes may reuse previously verified references; this exception must not be used to build an entire feature without a reference. Keep research proportional to uncertainty and impact.
- Judge reference projects by problem fit, implementation clarity, meaningful tests, maintenance and issue handling, and applicable licensing. Stars and reputation are screening signals, not proof of quality; low recent commit activity alone does not disqualify a stable project. Read the relevant implementation before adopting its ideas.
- Distinguish borrowing a design idea from copying code or adding a dependency; using an open-source reference does not require adopting its code or dependencies. For code reuse or dependencies, also assess license obligations, maintenance cost, and security boundaries. If no suitable reference is found, report what was searched, why the candidates do not fit, and the unresolved implementation difficulties. Stop before implementing a complete feature from scratch unless the user explicitly authorizes that exception after receiving this explanation; do not select an unsuitable project just to satisfy the research requirement.

## Domain Expertise & Agent Design

- For specialized problems, learn from authoritative documentation, original research, mature project implementations, and expert guidance with demonstrated practical evidence before designing a solution. Do not invent domain practices or present intuition as established expertise.
- Explain what was learned, why it applies to this project, and its limitations. Expert recommendations inform design decisions; validate their applicability instead of treating them as universal rules.
- When designing prompts, Skills, tools, or Agent workflows, identify their distinct responsibilities: prompts guide goals, context, constraints, and decisions; Skills package task-specific methods, resources, and workflows; tools and runtime code execute operations and enforce contracts and permissions. Fix contract or enforcement problems in the responsible code rather than relying only on additional prompt instructions.
- Evaluate prompt and Skill changes against representative tasks, boundary cases, and known failures, comparing behavior before and after the change. More detailed wording alone is not evidence of better Agent performance. Prefer simple, composable designs and clear tool interfaces, adding complexity only when verified needs justify it.

## Debugging & Change Impact

- Before changing code for a bug, reproduce it or establish a concrete evidence chain. Report the trigger, fault location, and root cause, distinguishing confirmed findings from hypotheses. If the evidence is insufficient, continue investigating rather than presenting a guess as a diagnosis.
- Investigate why the bug exists, including design weaknesses, recent changes, invalid data, environmental differences, dependency behavior, and concurrency or timing interactions. Use the relevant implementation and change history to support causal claims.
- Before implementing a fix, trace the affected callers, downstream consumers, shared contracts, and other entry points that may have the same root cause. Explain the expected impact of the repair.
- Choose the smallest behavioral impact that fully removes the root cause and keeps responsibilities clear. A small diff or an added special case is not sufficient if it leaves the cause intact. Correct a faulty shared contract and its necessary callers when required, while keeping unrelated refactors out of the fix.
- Report the diagnosis briefly before implementing the repair, then continue within the authorized task scope; reporting does not itself require waiting for approval. Afterward, verify the original failure, directly affected upstream and downstream behavior, and relevant paths sharing the cause.

## Readability, Extensibility & Ownership

- Consider readability and extensibility in every design. Organize code around known variation points and clear responsibilities so reasonably foreseeable additions can be made locally without scattering changes across existing cases.
- Generalize genuinely shared behavior through suitable data structures, interfaces, or strategies. Do not force superficially similar cases into one abstraction or create frameworks, configuration layers, or unused features for purely hypothetical requirements.
- Keep protocol enums, security limits, and business invariants explicit when they are intentionally fixed. Avoid scattered magic values, duplicated rules, and scenario-specific branches mixed into the main flow; flexibility must preserve clear contracts and security boundaries.
- Give each business rule, configuration value, and authoritative state a clear owning module and source of truth. Reuse that authority across callers instead of maintaining competing implementations or independently writable copies.

## Evidence & Delivery

- Distinguish observed facts, inferences, assumptions, and design choices in analysis and reporting. Validate consequential assumptions early and disclose unresolved uncertainty.
- At completion, report the achieved behavior, key design and reference rationale, affected scope, verification actually performed, and any remaining issues or limitations. Scale the detail to the task; do not claim unperformed checks or unsupported improvements.

## Project Structure & Module Organization

Qings is an Electron, React, and TypeScript desktop app. Keep process-specific code separated:

- `src/main/index.ts` only assembles startup and shutdown.
- `src/main/desktop/` contains window security, project selection, secrets, updates, and file-write infrastructure.
- `src/main/ipc/` registers trusted renderer handlers, resolves project authorization, and adapts public service results and events to the renderer bridge.
- `src/main/llm/` contains model communication, Agent configuration, tools, and conversation execution. Conversation services receive a project path and event callback; they must not read desktop project state or depend on IPC.
- `src/main/project/` and `src/main/sessions/` own project resources and chat persistence. They must not depend on LLM orchestration.
- `src/preload/` exposes the narrow renderer bridge.
- `src/renderer/src/workbench/` coordinates project and window lifecycle across features. Feature modules expose their workbench entry via `index.ts` and may expose a focused contract to a sibling feature. Shared controls and interaction hooks stay in `components/` and `hooks/`.
- Services and features own their public parameter, result, error, and event contracts. Keep SDK objects and storage transactions inside their adapters. Rename files when their responsibilities change and update their callers, verification scripts, and index entries together.
- `src/shared/` holds types and data shared across processes.
- `resources/ai/` stores runtime/tool YAML, tool descriptions, Skills and references, and Markdown subagent definitions under `subagents/`; `prompts/` stores runtime prompt templates.
- `scripts/` contains protocol, schema, security, native, and workflow checks.
- `build/` contains packaging assets. Generated `out/`, `dist/`, and `node_modules/` content must not be committed.

## Development Index

Paths are relative to the repository root. Run verification entries with `npm run <name>`.

| Task | Start here | Focused verification |
| --- | --- | --- |
| Startup, window security, single instance, IPC bridge | `src/main/index.ts`, `src/main/desktop/window.ts`, `src/preload/index.ts`, `src/shared/electron-api.ts` | `verify:app-startup`, `verify:window-security`, `verify:single-instance`, `verify:trusted-ipc` |
| Project authorization, switch, release, close | `src/main/desktop/project-context.ts`, `src/main/ipc/project.ts`, `src/main/project/project-lifecycle.ts`, `src/renderer/src/workbench/` | `verify:project-identity`, `verify:project-lifecycle`, `verify:window-close`, `verify:window-close-ui` |
| Resource storage, rename order, commits, revisions | `src/main/project/vfs/index.ts`, `src/main/project/project-vfs.ts`, `src/main/project/project-commit.ts`, `src/main/desktop/replace-resource-file.ts`, `src/main/ipc/publish-resource-mutation.ts` | `verify:vfs`, `verify:atomic-write`, `verify:project-identity` |
| Shared file sidebar, file tree, manuscript, area-scoped content search, counts | `src/renderer/src/features/editor/FileExplorer.tsx`, `src/main/project/file-tree-service.ts`, `src/main/project/manuscript-service.ts`, `src/main/project/search/project-search-service.ts`, `src/main/project/vfs-statistics.ts` | `verify:vfs`, `verify:vfs-ui` |
| Backstage planning, editable folders and companion reading | `src/shared/workspace-area.ts`, `src/main/project/manuscript-service.ts`, `src/renderer/src/features/editor/index.ts`, `src/renderer/src/features/editor/BackstageReader.tsx`, `src/renderer/src/features/editor/backstage-reader.css` | `verify:vfs`, `verify:vfs-ui`, `verify:display-performance`, `verify:document-sessions` |
| Project memory | `prompts/main-agent.md`, `src/main/project/memory-service.ts`, `src/main/llm/conversation/conversation-turn.ts`, `src/main/ipc/project.ts`, `src/renderer/src/features/editor/index.ts` | `verify:vfs`, `verify:vfs-ui`, `verify:pi-conversation`, `verify:memory-evaluation`, `evaluate:memory` (local model) |
| Skill management, bundled refresh, reading and discovery | `src/main/project/skill-service.ts`, `src/main/ipc/skills.ts`, `src/main/llm/registry/skill-registry.ts`, `src/renderer/src/features/skills/index.ts` | `verify:skills`, `verify:pi-skills`, `verify:vfs-ui` |
| Novel writing style analysis and style profiles (automatic invocation off by default) | `resources/ai/skills/fiction-style-analysis/SKILL.md`, `scripts/fixtures/skill-routing/` | `verify:skills`, `evaluate:skill-routing` (local model) |
| Editing, source line endings, document scrollbars, recovery drafts, selection and reading | `src/renderer/src/components/markdown-editor/`, `src/renderer/src/components/writing-layout.ts`, `src/renderer/src/hooks/document-session.ts`, `src/main/project/editor-draft-store.ts`, `src/renderer/src/workbench/useSelectedText.ts` | `verify:live-markdown-editor`, `verify:document-sessions`, `verify:chat-mention-ui`, `verify:reading-interactions` |
| Workbench layout, sidebar folding, project name, appearance, preferences, document position | `src/renderer/src/App.tsx`, `src/renderer/src/workbench.css`, `src/renderer/src/styles/glass.css`, `src/renderer/src/features/settings/index.ts`, `src/main/project/project-ui-state-store.ts` | `verify:project-ui-state`, `verify:vfs-ui` |
| Application themes, shared controls and editor theming | `src/shared/app-themes.ts`, `src/renderer/src/themes/appThemes.ts`, `src/renderer/src/themes/monacoTheme.ts`, `src/renderer/src/styles/index.css`, `src/renderer/src/styles/ui.css` | `verify:ui-system`, `verify:vfs-ui`, `verify:live-markdown-editor`, `verify:manuscript-diff-ui`, `verify:window-close-ui` |
| Error notifications and recovery controls | `src/renderer/src/utils/toastManager.tsx`, `src/renderer/src/hooks/useRecoverableSave.ts` | `verify:app-update-ui`, `verify:vfs-ui`, `verify:window-close`, `verify:tool-output-ui` |
| Project background upload and automatic theme matching | `src/renderer/src/hooks/useProjectAppearance.ts`, `src/renderer/src/themes/background-theme.worker.ts`, `src/renderer/src/themes/selectBackgroundTheme.ts` | `verify:vfs-ui`, `verify:project-ui-state`, `verify:image-assets` |
| Chat runs, native sessions, fixed session prompts, branches, attachments | `src/main/ipc/chat.ts`, `src/main/ipc/sessions.ts`, `src/main/llm/conversation/index.ts`, `src/main/llm/conversation/conversation-session.ts`, `src/main/sessions/`, `src/renderer/src/features/chat/index.ts` | `verify:pi-conversation`, `verify:pi-sessions`, `verify:system-messages`, `verify:chat-lifecycle`, `verify:chat-branches`, `verify:chat-images`, `verify:chat-errors` |
| Chat virtual-path completion and selection references | `src/renderer/src/features/chat/MentionInput.tsx`, `src/renderer/src/features/chat/useChatMentions.ts`, `src/renderer/src/features/chat/mentionResolver.ts`, `src/main/ipc/files.ts`, `src/main/project/vfs/index.ts` | `verify:chat-mentions`, `verify:chat-mention-ui`, `verify:project-identity` |
| Chat image uploads, clipboard paste, `@/images`, preview and inline references | `src/renderer/src/features/chat/MentionInput.tsx`, `src/renderer/src/features/chat/ChatImagePreview.tsx`, `src/renderer/src/features/chat/chat-turn-context.ts`, `src/main/sessions/chat-image-assets.ts`, `src/main/sessions/chat-image-references.ts`, `src/main/llm/runtime/pi-agent-runtime.ts` | `verify:chat-images`, `verify:chat-mentions`, `verify:chat-mention-ui`, `verify:chat-branches`, `verify:current-protocols` |
| Model settings, auxiliary models, ChatGPT, transports, usage | `src/main/llm/models/model-settings.ts`, `src/main/llm/models/chatgpt-reasoning.ts`, `src/main/project/ai-settings-store.ts`, `src/main/project/llm-config-store.ts`, `src/main/project/model-config-store.ts`, `src/main/project/token-usage-store.ts`, `src/renderer/src/modelProviders.tsx`, `src/renderer/src/features/settings/AuxiliaryModelsPanel.tsx`, `src/renderer/src/features/settings/UsageSection.tsx` | `verify:llm-config`, `verify:model-catalog`, `verify:chatgpt`, `verify:pi-reasoning`, `verify:model-transports`, `verify:token-usage`, `verify:model-management-ui`, `verify:chat-usage-ui` |
| Auxiliary model routing, title generation, delegation and attribution | `src/main/llm/models/auxiliary-model-router.ts`, `src/main/llm/conversation/model-requests.ts`, `src/main/llm/subagents/subagent-runtime.ts`, `src/main/llm/conversation/chat-run.ts`, `src/main/ipc/chat.ts` | `verify:pi-model-requests`, `verify:model-transports`, `verify:pi-subagents`, `verify:pi-conversation`, `verify:token-usage` |
| AI settings layout, in-page provider details and model forms | `src/renderer/src/features/settings/AISection.tsx`, `src/renderer/src/features/settings/ai-settings.css`, `src/renderer/src/features/settings/ProviderKeyPanel.tsx`, `src/renderer/src/features/settings/ProviderModelsPanel.tsx` | `verify:model-management-ui`, `verify:ui-system` |
| Prompts, tool catalog and subagents | `prompts/`, `resources/ai/tool-descriptions/`, `resources/ai/subagents/`, `src/main/llm/prompt-composer.ts`, `src/main/llm/registry/tool-registry.ts`, `src/main/llm/runtime/`, `src/main/llm/subagents/`, `scripts/evaluate-agent.cjs` | `verify:system-messages`, `verify:pi-conversation`, `export:system-prompt`, `verify:pi-schemas`, `verify:tool-descriptions`, `verify:subagent-config`, `verify:pi-subagents`, `evaluate:skill-routing` (local model) |
| Tool results and turn file Diff | `src/main/llm/tools/common/tool-result.ts`, `src/main/project/turn-change-store.ts`, `src/main/ipc/chat.ts`, `src/renderer/src/features/chat/TurnChanges.tsx`, `src/renderer/src/features/chat/TurnDiffViewer.tsx` | `verify:tool-lifecycle`, `verify:tool-result-projections`, `verify:tool-output-ui`, `verify:manuscript-diff-ui`, `verify:vfs` |
| Packaging, updates and release | `electron.vite.config.ts`, `electron-builder.yml`, `scripts/package-windows.cjs`, `src/main/desktop/app-update.ts`, `src/shared/app-update.ts`, `src/renderer/src/features/settings/AppUpdatePanel.tsx`, `.github/workflows/build.yml`, `.github/workflows/release.yml`, `scripts/release-version.cjs`, `scripts/github-release.cjs` | `verify:windows-installer`, `verify:app-update`, `verify:app-update-ui`, `verify:installer-paths`, `verify:github-release`, `verify:packaged-dependencies` |

For architecture work, also run `verify:module-boundaries`, `verify:source-reachability`, `verify:current-protocols`, and `verify:trusted-ipc`. Use `verify:project-docs` when updating paths, commands, or local guides.

## Build, Test, and Development Commands

Use a Node.js version satisfying `engines.node` in `package.json`, and install exact dependencies with `npm ci`.

- `npm run dev` starts Electron with hot reload.
- `npm run typecheck` checks both Node/Electron and renderer TypeScript projects.
- `npm run verify:module-boundaries`, `npm run verify:chat-state`, and `npm run verify:trusted-ipc` check module dependencies, chat state transitions, and production IPC authorization.
- `npm run build` creates the production bundles in `out/`.
- `npm run preview` launches the built app locally.
- `npm run dist:win` builds the Windows installer; `npm run dist:dir` creates an unpacked package.
- `npm run verify:skills`, `npm run verify:subagent-config`, and `npm run verify:pi-schemas` validate Skills, subagent declarations, and tool schemas. Run the relevant `verify:*` scripts when changing handoffs, IPC security, storage, fuses, or writing workflows.
- `npm run verify:project-docs` checks design links, implementation entries, verification commands, and the separation between versionable designs and local development material. Prompt assembly checks belong to `verify:system-messages`. Chat input and stored metadata checks belong to `verify:current-protocols`.

## Versioning & Compatibility

- `package.json`'s `appVersion` is the single source of truth for the application version. Leave npm's `version` field unset in the source manifest and lockfile.
- Update `appVersion` when preparing a commit. If the user specifies a version, use that version. Otherwise, increment the patch component by one from the current committed version, keeping the major and minor components unchanged (for example, `1.2.3` becomes `1.2.4`).
- Any `0.x.x` version denotes an internal development build that has not entered the public release stage.
- Unless the user explicitly asks for backward compatibility, tests and implementation do not need to support behavior, protocols, persistence formats, or structures from earlier versions. Prefer the best current design, including breaking, protocol-level, or structural refactors, over compatibility shims and legacy paths.

## Coding Style & Naming Conventions

Use TypeScript with two-space indentation and single-quoted strings. Follow the surrounding file's semicolon style; no formatter is configured. Name React components and files in `PascalCase`, hooks as `useCamelCase`, functions and variables in `camelCase`, and constants in `UPPER_SNAKE_CASE`. Keep renderer code out of Node APIs; route privileged work through typed preload and IPC boundaries.

- In UI changes, omit explanatory copy for controls and displayed values, including inline descriptions and hover tooltips. Include such copy only when the user explicitly requests it. Keep necessary control labels, accessibility names, and actionable status or error feedback.

## Testing Guidelines

The project uses focused verification scripts rather than a unit-test framework or coverage threshold. Before submitting, run `npm run typecheck`, `npm run build`, and each relevant `verify:*` command. Add deterministic checks under `scripts/` using the `verify-<area>.cjs` naming pattern.

- Verify user-observable outcomes, relevant failure paths, and important boundaries rather than merely mirroring implementation details. For bug fixes, add or update a meaningful regression check when appropriate and confirm it detects the original failure and passes after the repair.
- Never weaken checks or change expected results merely to hide a defect. Update expectations only when the intended behavior changes, and explain the reason.

## Commit & Pull Request Guidelines

Follow the repository's Conventional Commit pattern: `feat(chat): rename sessions`, `fix: prevent tool loops`, or `refactor(ai): simplify handoffs`. Keep commits scoped and imperative. Pull requests should explain behavior and risk, list verification commands, link relevant issues, and include screenshots or recordings for renderer changes. Call out changes to agent schemas, preload APIs, persistence formats, or packaging configuration.

## Security & Configuration

Never commit API keys, `.env*` files, user projects, or local databases. Preserve renderer URL validation, path-containment checks, and trusted IPC handling. Store API keys and ChatGPT login credentials through the existing `secretStore` abstraction, backed by the project’s plaintext `.Qings/.llm.yaml` by explicit user choice. Never store credentials in renderer storage or expose ChatGPT tokens through IPC.
