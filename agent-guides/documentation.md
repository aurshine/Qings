# Documentation Guide

## Purpose

Documentation is the durable knowledge layer of the project. It helps developers and Coding Agents understand the system, make informed decisions, and preserve architectural intent across changes.

Write documentation to complement the implementation, not to duplicate it.

## Document Ownership

Each category of knowledge must have a clear authoritative location.

| Location | Responsibility |
| --- | --- |
| `AGENTS.md` | Repository-wide development rules and behavioral constraints |
| `docs/development-index.md` | Implementation entry points and source navigation |
| `docs/project-structure.md` | System architecture, module ownership, dependencies, and collaboration |
| `docs/scripts-guide.md` | Development commands, verification procedures, and check coverage |
| Module design documents | Implemented module behavior, design rationale, contracts, and invariants |
| `development/` | Requirements, proposed designs, confirmed decisions awaiting implementation, implementation plans, and temporary development material |
| `local-docs/` | Private local references for developers and Coding Agents, such as personal conventions or internal project context |
| `agent-guides/` | Task-specific development methods and workflows |

Keep detailed information in its owning document. Other documents may summarize it briefly and link to the authoritative source.

Do not maintain competing descriptions of the same contract or behavior.

## Documentation Principles

- Describe the current implemented system in `docs/`. Keep proposed or unimplemented designs in `development/`.
- Distinguish implemented behavior, confirmed future decisions, unconfirmed proposals, and assumptions.
- Prioritize information that cannot be easily inferred from a single source file.
- Explain important design decisions, their rationale, and relevant tradeoffs.
- Document behavioral contracts, ownership, dependencies, state transitions, and invariants.
- Describe what a module owns and what lies outside its responsibility.
- Avoid restating obvious implementation details or reproducing large sections of source code.
- Do not invent behavior, interfaces, extension points, or guarantees that the implementation does not provide.
- Prefer concise, precise statements over generic explanations or promotional language.
- Keep documents self-contained enough to understand their subject, while linking to related documents for detailed knowledge.

## Document Structure

Organize documents around their subject rather than the chronological development process.

Use descriptive headings with a consistent hierarchy. Each section should have a distinct responsibility.

For module design documents, use the following structure where applicable:

1. Overview: purpose, scope, and non-goals.
2. Design Rationale: important decisions and tradeoffs.
3. Architecture: components, responsibilities, and dependencies.
4. Data Model: important structures, state, and semantics.
5. Public Contracts: interfaces, inputs, outputs, errors, and guarantees.
6. Core Workflows: execution paths and interactions between components.
7. Invariants & Constraints: conditions that must remain true.
8. Failure Handling: relevant failures and recovery behavior.
9. Extension Points: supported extension mechanisms and their boundaries.
10. Examples: representative scenarios and meaningful boundary cases.
11. Verification: relevant checks and behavioral acceptance criteria.

This is a flexible template, not a mandatory checklist. Omit irrelevant sections and adapt the structure to the complexity of the subject.

Do not create empty sections merely to satisfy the template.

## Presentation & Examples

Choose the representation that best communicates the information.

- Use prose for design rationale and conceptual explanations.
- Use tables for structured comparisons, responsibilities, fields, and contracts.
- Use diagrams for meaningful relationships, execution flows, and state transitions.
- Use code blocks for interface signatures, data structures, configuration, and examples.
- Use lists for independent rules, constraints, and procedures.

Include examples when they clarify behavior that would otherwise be ambiguous, especially for:

- Public interfaces and data formats.
- Resource ownership and permission boundaries.
- State transitions and lifecycle management.
- Error semantics and recovery behavior.
- Complex interactions between modules.

Examples must be consistent with the documented contract and actual implementation. Clearly identify illustrative pseudocode when it is not executable code.

Do not repeat the same information in multiple representations unless doing so materially improves understanding.

## Source References & Terminology

- Use repository-relative paths and Markdown links when referring to project files.
- Refer to actual modules, symbols, configuration fields, and public interfaces.
- Prefer stable module entry points over exhaustive lists of internal files.
- Use consistent terminology across documentation, source code, and public contracts.
- Define project-specific terms when their meaning is not obvious.
- Cite external references when a design materially relies on their ideas, findings, or implementation.

External references support design rationale; they do not replace documentation of the project's own behavior.

## Documentation Maintenance

Update affected documentation together with implementation changes.

Review documentation when a change modifies:

- Public interfaces or behavioral contracts.
- Module ownership or dependency relationships.
- Core execution workflows or state transitions.
- Data structures, persistence formats, or configuration.
- Security, permission, or resource boundaries.
- Important failure handling or recovery behavior.
- Verification commands or their coverage.
- Implementation entry points.

Update only the affected knowledge and its relevant references.

Remove obsolete descriptions, examples, and links rather than appending corrections to outdated content.

Do not turn current design documentation into a changelog. Preserve historical records separately when they remain useful.

When implementing an approved design, reconcile the current documentation with the actual implementation. Do not simply copy the proposed design into `docs/` without verification.

When documentation and implementation disagree, investigate the discrepancy. Distinguish stale documentation from an implementation defect before deciding what to change.

## Documentation Quality Checklist

Before completing a documentation change, verify that:

- The document has a clear purpose and ownership.
- Statements about implemented behavior match the source code.
- Design rationale and important invariants are preserved.
- Proposed behavior is not presented as implemented behavior.
- Interfaces, examples, paths, and links are accurate.
- Related authoritative documents remain consistent.
- Obsolete information and unnecessary duplication are removed.
- The document contains enough context to guide future development without requiring unrelated development history.

Scale the review to the scope and importance of the change.
