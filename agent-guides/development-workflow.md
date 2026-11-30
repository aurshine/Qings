# Development Workflow Guide

This guide supplements the [repository guidelines](../AGENTS.md). Read the sections relevant to the task. It describes how to carry out development work, not an additional authorization to implement changes.

## Choose the Workflow

| Task | Workflow | Expected result |
| --- | --- | --- |
| Discussion, research, or review | Inspect relevant evidence and explain judgment and tradeoffs | Findings or recommendations, recorded in files only at the user's request |
| Collaborative design | Establish outcomes, discuss unresolved decisions, research as needed, record confirmed decisions | A coherent design and verification criteria |
| Substantial feature or optimization | Define outcomes, inspect implementation, research and compare approaches, implement, verify | A scoped implementation with evidence |
| Bug fix | Reproduce or establish evidence, diagnose, trace impact, repair, verify | Root-cause correction and regression evidence |
| Well-understood local change | Locate the owning code, modify within scope, run relevant checks | A focused change without unnecessary research or process |
| Agent engineering | Follow the [Agent engineering guide](agent-engineering.md) | Behavior and contract changes supported by evaluation |

Use the [development index](../docs/development-index.md) to find implementation and the [scripts guide](../docs/scripts-guide.md) to select verification. Do not create formal plans, documents, or research reports for trivial changes unless requested.

## Outcome-Driven Design

For new development, optimization, and nontrivial refactoring:

1. Establish the intended user-observable outcome, constraints, acceptance criteria, and relevant failure scenarios. Separate actual requirements from suggested implementations.
2. Read the relevant implementation, owning design document, and public contracts. Identify the existing module boundaries and sources of truth.
3. Research the uncertain parts as described below. Compare applicable approaches using their impact on outcomes, implementation cost, maintenance, failure behavior, and architecture.
4. Choose the simplest coherent design that satisfies confirmed requirements. Explain meaningful tradeoffs and any optional quality improvements deliberately excluded.
5. Implement only the authorized design. Verify the acceptance criteria and affected boundaries, and synchronize the implemented-system documentation.

For collaborative design, record each confirmed decision for unimplemented work in the relevant design record under `development/` before moving on, including related examples and verification requirements. Keep alternatives and unconfirmed proposals outside the design contract. Once the decision is implemented and verified, update the relevant `docs/` pages to match the resulting behavior. Continue to the next unresolved functional point without repeatedly asking whether to proceed with discussion. State when the design discussion is complete.

Challenge unreasonable proposals with concrete evidence, not judgments about the user's expertise. If the cost is disproportionate, the architecture would be undermined, or special cases would make the design difficult to maintain, explain the consequences and recommend a simpler alternative. Pause the rejected implementation until the user explicitly confirms proceeding. If confirmed, implement within scope and disclose remaining tradeoffs.

## Technical Research

### When to research

Research unfamiliar technical areas, significant architectural changes, complex features, and uncertain specialized practices before choosing the design. Use established project patterns and previously validated references for straightforward local changes. Research should resolve uncertainties, not produce paperwork or force a dependency.

### How to research

- Identify the specific problems, contracts, failure modes, and constraints that need external evidence.
- Consult authoritative documentation, original research, mature open-source implementations, and expert guidance with demonstrated practical evidence. Prefer primary sources for API behavior and implementation claims.
- Select references by problem fit, implementation clarity, meaningful tests, maintenance and issue handling, and licensing. Stars and reputation are screening signals, not proof of quality. A stable project is not automatically unsuitable because it has few recent commits.
- Read the relevant implementation before adopting its ideas. Identify the mechanisms that matter, what evidence supports them, how they fit Qings' architecture, and what limitations remain.
- Compare applicable approaches against the confirmed outcomes. Adapt ideas to existing module boundaries instead of importing an entire architecture unnecessarily.
- Distinguish borrowing design ideas, copying source code, and adding dependencies. For code reuse or dependencies, evaluate licensing obligations, maintenance cost, and security boundaries.

### When evidence is insufficient

Do not invent domain practices or use an irrelevant project as a token reference. If adequate references cannot be found for substantial unfamiliar work, explain the search performed, why candidates do not fit, which technical difficulties remain, and the proposed original approach. Obtain explicit authorization before implementing a complete solution from scratch. For an established local change, reuse the known approach without unnecessary external research.

## Debugging & Change Impact

### Establish the diagnosis

1. Identify the observed failure, expected behavior, trigger, and relevant environment. Reproduce the problem or establish a concrete evidence chain.
2. Trace the execution path and relevant state. Inspect the owning implementation, invalid inputs, recent changes, dependencies, environment differences, concurrency, and timing as applicable.
3. Distinguish hypotheses from confirmed facts. Establish the fault location and causal mechanism before claiming a root cause. If evidence is insufficient, continue investigating or disclose the specific blocker.
4. Trace affected callers, downstream consumers, shared contracts, and other entry points that may share the same cause. Determine the expected impact of the repair.

Briefly report the diagnosis and expected impact before changing code for a nontrivial bug. Reporting does not require waiting for approval when the repair is already authorized.

### Repair and verify

- Choose the smallest behavioral impact that fully removes the root cause and preserves clear responsibilities. A small diff or local special case is not inherently a better fix if the underlying defect survives.
- Correct a faulty shared contract and its necessary callers when required. Avoid unrelated refactoring and preserve existing user changes.
- Verify the original failure, directly affected upstream and downstream behavior, and relevant paths sharing the cause. Add or update a deterministic regression check when appropriate; when feasible, demonstrate that it detects the original failure and passes after the repair.
- Do not weaken checks or modify expected results merely to hide a defect. Change expectations only for a deliberate change in intended behavior.

## Delivery Checklist

For substantial changes, ensure the confirmed outcome, relevant failures, public contracts, and affected paths have been addressed. Review affected documentation and index entries; select and run verification according to the root guidelines and scripts guide. Report what was changed, why, what was actually verified, and what remains uncertain or unverified. Scale reporting to the task.
