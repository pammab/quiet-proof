// What the viewer page does on open, for shared links with an "opened" record. Pure (browser + Node) so it can be tested.
// A one-time link is a courtesy check, not copy protection: the figures travel inside the link itself.

/**
 * @param {{ revocable: boolean, oneTime: boolean, status: {state, openedAt}, own: boolean, seenHere: boolean }} p
 * @returns {{ block: boolean, mark: boolean, note: "own"|"opening"|"unknown-one-time"|"" }}
 *   block: show the "already opened" screen instead of the figures; mark: record the first open.
 */
export function openDecision({ revocable, oneTime, status, own, seenHere }) {
  if (!revocable) return { block: false, mark: false, note: "" };
  if (status.state === "unknown") return { block: false, mark: false, note: oneTime ? "unknown-one-time" : "" };
  if (status.state !== "active") return { block: false, mark: false, note: "" };
  if (own) return { block: false, mark: false, note: "own" };
  if (!status.openedAt) return { block: false, mark: true, note: "opening" };
  if (oneTime && !seenHere) return { block: true, mark: false, note: "" };
  return { block: false, mark: false, note: "opening" };
}
