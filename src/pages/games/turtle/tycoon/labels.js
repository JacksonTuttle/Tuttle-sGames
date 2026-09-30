/**
 * labels.js — the tab names and the duration formatter.
 *
 * Two pure helpers, pulled out because the panels and the modals both need
 * them and the parent does too — three files importing from a component file
 * is the shape react-refresh/only-export-components exists to stop.
 */
/**
 * THE TABS, AND WHY THEY LIVE IN A CONSTANT.
 *
 * "Look" rather than "Turtle", which is what this tab used to be called. The
 * switch above it now has a Turtle button of its own, and two controls on one
 * screen reading Turtle and meaning different things is a coin toss every time
 * somebody wants to repaint him.
 *
 * The rename is also what broke the chest. The reward card told a player who
 * had just found a rare shell to "put it on him in the Turtle tab" — a tab
 * that had not existed for months. They went looking, found the only tab that
 * counts found things (Finds) reading 0 / 5, and reported the chest as empty.
 * The shell was in the wardrobe the whole time; the directions were not.
 *
 * So the names are written ONCE and every piece of copy that sends a player
 * somewhere reads them from here. A tab that gets renamed again now renames
 * itself everywhere, and `tabLabel` throws on an id that is not a real tab
 * rather than quietly printing "undefined tab".
 */
export const TABS = [
  ['quests', 'Quests'], ['upgrades', 'Upgrades'], ['arcade', 'Arcade'],
  ['finds', 'Finds'], ['look', 'Look'],
];

export function tabLabel(id) {
  const found = TABS.find(([k]) => k === id);
  if (!found) throw new Error(`No such tab: ${id}`);
  return found[1];
}

/** A duration as something you can read at a glance. Deliberately coarse above
 *  an hour — "6h 12m" is what you want to know, "6h 12m 04s" is a stopwatch. */
export function human(ms) {
  if (ms <= 0) return 'ready';
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}
