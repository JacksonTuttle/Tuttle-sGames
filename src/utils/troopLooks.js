/**
 * troopLooks.js — what each troop is made of, as data.
 *
 * Split out of TroopArt.jsx for the reason warfareTour.js was: a file that
 * exports both a component and constants breaks fast refresh, and the lint
 * rule that says so is right. It is also the half worth reading on its own —
 * changing what the army looks like should not mean opening a file of SVG.
 */

/**
 * WHAT EACH ONE LOOKS LIKE.
 *
 * `plan` is the body, `kit` is what it carries. Colours are picked so the
 * roster stays legible at the size the board actually draws it — about thirty
 * pixels — where hue is the only thing that survives and detail is not.
 */
export const LOOK = {
  grunt:     { plan: 'turtle', shell: '#4f7f3e', skin: '#cfe0a0', kit: 'sword',  metal: '#e4ebf2' },
  scout:     { plan: 'turtle', shell: '#c39a52', skin: '#f0dcae', kit: 'none',   lean: true },
  archer:    { plan: 'turtle', shell: '#6e63a6', skin: '#ded6f5', kit: 'bow',    metal: '#e8c98a' },
  swarmling: { plan: 'bug',    shell: '#8fa2b8', skin: '#d6e2ee' },
  sapper:    { plan: 'turtle', shell: '#a8523c', skin: '#f3cbb4', kit: 'keg',    metal: '#d8503c' },
  ram:       { plan: 'log',    shell: '#8a6238', skin: '#c69a63' },
  thief:     { plan: 'turtle', shell: '#8a7f4a', skin: '#efe3ab', kit: 'coin',   metal: '#f0cf8c' },
  lancer:    { plan: 'turtle', shell: '#4a6f8f', skin: '#cfe2f0', kit: 'lance',  metal: '#e4ebf2' },
  bomber:    { plan: 'turtle', shell: '#7a5a86', skin: '#e5d2ef', kit: 'shell',  metal: '#3f3550' },
  hound:     { plan: 'bird',   shell: '#5f7f93', skin: '#cfe4ef' },
  miner:     { plan: 'turtle', shell: '#6d6152', skin: '#ddd0bb', kit: 'pick',   metal: '#cfd6dd' },
  hawk:      { plan: 'bird',   shell: '#8c6a3f', skin: '#f0d8a8' },
  wizard:    { plan: 'turtle', shell: '#2f6f7f', skin: '#bfe8f0', kit: 'staff',  metal: '#7fe0f0' },
  balloon:   { plan: 'float',  shell: '#c8555f', skin: '#f2c6c9' },
  valkyrie:  { plan: 'turtle', shell: '#9a5f7f', skin: '#f0cfe0', kit: 'ring',   metal: '#f0e0a0' },
  healer:    { plan: 'turtle', shell: '#3f8f6a', skin: '#c8f0dc', kit: 'heart',  metal: '#7fe6a8' },
  witch:     { plan: 'turtle', shell: '#4a3f6a', skin: '#d8cfe8', kit: 'wand',   metal: '#b98cf0' },
  brute:     { plan: 'turtle', shell: '#7a5030', skin: '#e8c49a', kit: 'shield', metal: '#c8b078', big: true },
  golem:     { plan: 'rock',   shell: '#6f7787', skin: '#9aa3b2', big: true },
  titan:     { plan: 'rock',   shell: '#8a6f5a', skin: '#c0a68e', big: true },
};

/** Every troop the art knows about — so a test can compare it against the
 *  roster instead of somebody remembering to look. */
export const ART_IDS = Object.keys(LOOK);

/** What to draw a troop as, or null if there is no art for it. NULL RATHER
 *  THAN A DEFAULT: a troop quietly drawn as a Footsoldier would put the wrong
 *  character on the board and never report it. */
export const artFor = (id) => LOOK[id] || null;
