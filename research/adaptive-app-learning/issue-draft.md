# Proposal: evidence-verified cross-app skill learning

### Goal or use case

When I ask Poki to find information in a previously unseen iPhone app, it should be able to learn a safe, task-scoped navigation pattern and reuse the verified intent in another app, rather than require a new app-specific patch.

### Current limitation

Poki already supports semantic skill replay, app memory, end checks, stale-skill handling and Decider-based repairs. Those are valuable. The proposed gap is a structured, evidence-backed contract for cross-app transfer and bounded exploration when no existing skill fits. No measured real-device performance claim is made yet.

### Affected area in Poki

Poki iPhone app

### Impact

Users who frequently use unfamiliar apps or encounter app layout and localization changes. Potential reduction in repeated app-specific adaptation; this is a hypothesis to measure, not a claimed result.

### Proposed solution

Would a small opt-in research experiment for evidence-verified intent contracts be welcome? Reuse existing look/do, Skill, Memory, Decider and approval logic. Learn only from confirmed task outcomes; rebind every target from fresh screen observations; stop on ambiguity, unknown effects, or unconfirmed input. Do not authorize side effects through learned knowledge. Start with a controlled fixture and compare against the existing Poki baseline on held-out app tasks, with identical budgets and state-based success checks. No new background exploration or changes to phone-operation primitives. The fork-only prototype now has seven reproducible offline experiments, including two explicit deceptive-control counterexamples; a mock evidence gate withheld all five original hints without independent evidence. The standalone Swift adapter passed 21/21 Linux tests against the actual PokiCore dependency, including five Core-generated look results from the existing synthetic runner and six task-local ledger cases ([run](https://github.com/Dreaminmaster/poki/actions/runs/48567317158)). This is not real-device evidence. Would an initial, task-local, opt-in read-only shadow feasibility review be welcome? It would not modify decisions, invoke additional phone tools, persist observations, or grant permissions. No upstream implementation is proposed without your agreement. AI assistance: ChatGPT.
