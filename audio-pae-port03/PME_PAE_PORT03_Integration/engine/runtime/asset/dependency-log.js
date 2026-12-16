/**
 * Dependency log — what a render actually asked for.
 *
 * Both ART-A01.3 defects came from the same root: a hand-written list of dependencies
 * stood in for the truth. Production C declared three foley entries and resolved a
 * fourth; expressions declared three and resolved none, because the renderer looked up
 * ids like `expr_curiosity`, which do not exist — expressions are not assets, they are
 * `EXPRESSIONS[x].sources`, and those are ordinary bank sounds.
 *
 * A declaration is a claim. This is the record. Every asset lookup a render performs is
 * written here, with whether it was found, so the compiler can be driven by observed
 * usage instead of by a list somebody maintained by hand.
 *
 * `found: false` is never acceptable in the full distribution. If the production cannot
 * find something it asked for, the production is broken, and the compiler must refuse
 * rather than compile around it.
 */

export class DependencyLog {
  constructor(name) {
    this.name = name;
    this.entries = [];
    this.seen = new Map();
  }

  /**
   * Record one lookup.
   *
   * Repeated lookups of the same id are collapsed, because a busy timeline asks for
   * `step_wood` many times and the dependency is the id, not the call count. The count
   * is kept: it is evidence of how much the production depends on the asset.
   */
  record(kind, id, found) {
    const key = `${kind}:${id}`;
    const existing = this.seen.get(key);
    if (existing) {
      existing.count += 1;
      // A later failure must not be masked by an earlier success, or the reverse.
      if (!found) existing.found = false;
      return;
    }
    const entry = { kind, id, found: !!found, count: 1 };
    this.seen.set(key, entry);
    this.entries.push(entry);
  }

  /** Everything requested that was not there. */
  missing() {
    return this.entries.filter((e) => !e.found);
  }

  /** The set the compiler must ship, as "<kind>:<id>". */
  required() {
    return [...new Set(this.entries.filter((e) => e.found).map((e) => `${e.kind}:${e.id}`))];
  }

  toJSON() {
    return {
      production: this.name,
      note: "What this render actually asked for. A missing entry means the production " +
            "could not find an asset it needed; that is a defect, not a compilation detail.",
      requested: this.entries,
      missing: this.missing(),
      ok: this.missing().length === 0,
    };
  }
}

/**
 * Resolve an expression's source from the bank, recording each attempt.
 *
 * Expressions name their sources in order of preference and take the first that exists.
 * The attempts before the hit are recorded too: they explain why an expression chose one
 * source over another, which a list of final dependencies cannot.
 */
export function resolveExpressionSource(log, expr, load) {
  for (const id of expr.sources ?? []) {
    const audio = load(id);
    log.record("sound", id, !!audio);
    if (audio) return { id, audio };
  }
  return null;
}
