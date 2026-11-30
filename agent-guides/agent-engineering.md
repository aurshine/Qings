# Agent Engineering Guide

This guide is for Coding Agents developing Qings' Agent system. It supplements the [repository guidelines](../AGENTS.md). It is not a runtime prompt or a Skill shipped to Qings users.

## Responsibility Boundaries

| Layer | Responsibility |
| --- | --- |
| Prompt | Goals, contextual information, constraints, decision guidance, and interaction behavior |
| Skill | Task-specific methods, reusable workflows, domain knowledge, and resources |
| Tool | Explicit operations and their parameter, result, error, and behavioral contracts |
| Runtime | Execution, state, permission enforcement, validation, and operational invariants |

Identify which layer owns the problem before changing it. Do not use additional prompt instructions as a substitute for correcting faulty tool contracts, runtime behavior, or missing permission enforcement. Prefer clear, composable interfaces and avoid duplicating the same rule across layers.

For implementation entry points, use the [development index](../docs/development-index.md). Consult the [project structure](../docs/project-structure.md) and relevant module designs before changing public contracts.

## Design & Research

- Define the intended observable Agent behavior, relevant context, available operations, failure scenarios, and success criteria before choosing a prompt or workflow change.
- Inspect the current prompt composition, Skill discovery and invocation, tool registry and contracts, and runtime behavior as relevant. Do not infer the actual assembled context solely from an individual prompt file.
- For unfamiliar techniques, consult authoritative documentation, original research, mature implementations, and evidence-backed expert guidance. Follow the [technical research workflow](development-workflow.md#technical-research) to assess applicability and limitations.
- Prefer simpler and composable solutions. Add new instructions, Skills, tools, or orchestration only when they address a demonstrated need or confirmed requirement. Keep Qings' product Skills distinct from Coding Agent development guidance.

## Evaluate Behavior

1. Define representative tasks, boundary cases, and known failures. Establish the current behavior before changing it when feasible.
2. Determine the expected user-observable outcomes and the relevant tool, Skill, context, or runtime behavior. Check both intended invocation and avoidance of inappropriate invocation when relevant.
3. Make a focused change at the responsible layer. Preserve unrelated behavior and necessary architectural and security boundaries.
4. Compare behavior before and after using representative cases. Use repeatable fixtures or focused checks when appropriate, and distinguish deterministic contract validation from model-dependent observations.
5. Report the evidence, limitations, and unresolved failures. Do not claim improved Agent performance merely because a prompt is longer, more detailed, or appears more rigorous.

Use the existing evaluation and verification infrastructure where applicable, including `scripts/evaluate-agent.cjs` and relevant fixtures under `scripts/fixtures/skill-routing/`. Consult the [scripts guide](../docs/scripts-guide.md) for actual supported commands; do not assume an evaluation entry point applies to every Agent change.
