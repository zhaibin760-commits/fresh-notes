// Pure three-way merge for whole-document saves from multiple Electron windows.
// A window sends the revision it loaded; records changed only on one side win,
// while simultaneous edits to the same record keep the later arriving write.

function entryMap(snapshot) {
  const out = new Map();
  for (const note of snapshot.notes || []) {
    if (note && typeof note.id === 'string') out.set(note.id, { bucket: 'notes', note });
  }
  for (const note of snapshot.trash || []) {
    if (note && typeof note.id === 'string' && !out.has(note.id)) {
      out.set(note.id, { bucket: 'trash', note });
    }
  }
  return out;
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((key) => a[key] !== undefined);
  const keysB = Object.keys(b).filter((key) => b[key] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}

function sameEntry(a, b) {
  if (!a || !b) return a === b;
  return a.bucket === b.bucket && deepEqual(a.note, b.note);
}

function orderBucket(bucket, chosen, current, incoming) {
  const wanted = new Map([...chosen].filter(([, entry]) => entry.bucket === bucket));
  const result = [];
  const added = new Set();
  const currentIds = new Set((current[bucket] || []).map((note) => note && note.id));

  // Newly added or moved records should be visible first, matching the UI's
  // normal insertion behavior. Existing records retain the canonical order.
  for (const note of incoming[bucket] || []) {
    const entry = note && wanted.get(note.id);
    if (entry && !currentIds.has(note.id) && !added.has(note.id)) {
      result.push(entry.note);
      added.add(note.id);
    }
  }
  for (const note of current[bucket] || []) {
    const entry = note && wanted.get(note.id);
    if (entry && !added.has(note.id)) {
      result.push(entry.note);
      added.add(note.id);
    }
  }
  for (const [id, entry] of wanted) {
    if (!added.has(id)) result.push(entry.note);
  }
  return result;
}

export function mergeSnapshots(base, current, incoming) {
  const baseMap = entryMap(base);
  const currentMap = entryMap(current);
  const incomingMap = entryMap(incoming);
  const ids = new Set([...baseMap.keys(), ...currentMap.keys(), ...incomingMap.keys()]);
  const chosen = new Map();

  for (const id of ids) {
    const before = baseMap.get(id);
    const canonical = currentMap.get(id);
    const submitted = incomingMap.get(id);
    const incomingChanged = !sameEntry(submitted, before);
    // Keep the incoming write when it changed (including simultaneous conflicts,
    // where the later arriving write wins).
    const winner = incomingChanged ? submitted : canonical;
    if (winner) chosen.set(id, winner);
  }

  return {
    notes: orderBucket('notes', chosen, current, incoming),
    trash: orderBucket('trash', chosen, current, incoming),
  };
}
