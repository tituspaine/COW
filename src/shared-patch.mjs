// Compare serialized match-wide state by value, not by event count.
// This keeps patches correct when consecutive event batches have equal lengths.
export function sharedChanges(state, previousShared = {}) {
  const shared = {};
  const changes = {};
  for (const key in state) {
    if (key === 'players' || key === 'type' || key === 'tick') continue;
    const value = JSON.stringify(state[key]);
    shared[key] = value;
    if (value !== previousShared?.[key]) changes[key] = state[key];
  }
  return { shared, changes };
}
