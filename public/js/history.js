// Past GPS throws on a hole, drawn on the course map.

const ROUND_COLOURS = ['#ff6b2c', '#4fb3d9', '#9a7be0', '#4ecba0', '#ffc233', '#ff7fae'];

/** Colour for a round or a past tournament, stable across visits. */
export function historyColour(index) {
  return ROUND_COLOURS[index % ROUND_COLOURS.length];
}

/** Throws that belong on the history layer: landed, and not the live throw already drawn. */
export function pastThrows(throws, { me, holeNumber, mine, group, tournamentId, round }) {
  return (throws ?? []).filter((shot) => {
    if (shot.holeNumber !== holeNumber || (shot.spots?.length ?? 0) < 2) return false;
    const own = shot.userId === me;
    if (own && !mine) return false;
    if (!own && !group) return false;
    // The current round's own throw is already on the map as the live track.
    if (own && shot.tournamentId === tournamentId && shot.round === round) return false;
    return true;
  });
}

/** One legend row per round or past event, in the order they should appear. */
export function historyLegend(throws, users) {
  const seen = new Map();
  for (const shot of throws) {
    const key = `${shot.tournamentId}:${shot.round}`;
    if (seen.has(key)) continue;
    const who = users.find((u) => u.id === shot.userId);
    seen.set(key, {
      key, colour: shot.colour, label: shot.label,
      player: who?.name,
    });
  }
  return [...seen.values()];
}
