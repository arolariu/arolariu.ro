# RFC Writing Catalog

Open this only after explicit approval to create an RFC or to change a decision. The [RFC index](../../../../docs/rfc/README.md) owns when
to write one, numbering, statuses, and upkeep. The [template](../../../../docs/rfc/TEMPLATE.md) owns the structure; do not copy it here.

## Approval Boundary

Before approval you may collect evidence and outline the problem and the options. Do not write a decision as settled, or set an accepted or
implemented status, when:

- nobody has approved it;
- more than one materially different option is still open;
- it changes public behavior, security, data, infrastructure, dependencies, or material cost;
- an existing RFC seems to own the topic but conflicts with the code.

## Classify the Edit

1. **Factual correction or clarification:** cite the source and keep the decision and its consequences.
2. **Implementation alignment:** say what the code does and what the RFC intends. Do not silently rewrite either one.
3. **Changed decision:** stop until it is approved, then follow the index.

A moved path needs a new link. A changed behavior needs a fresh look at the decision and its consequences.

## Keep It Honest

- "Implemented" needs evidence in source, tests, or configuration.
- Describe current behavior before the decision, and label future work as future.
- Give credible alternatives under the same constraints, and include the operational and migration costs.
- Do not turn accidental behavior into a decision.
- Keep code excerpts short. Link the implementation instead of copying versions, commands, or inventories.
