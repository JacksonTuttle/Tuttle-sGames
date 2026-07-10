// Shared per-game routing info: Firestore collection for rooms and the
// app's route prefix. Used by the Friends "join active game" flow and by
// shared room-code links (/join/:game/:code).
export const GAME_INFO = {
  golf: { label: 'Golf', collection: 'golfRooms', route: '/golf' },
  fivecrowns: { label: 'Five Crowns', collection: 'fivecrownRooms', route: '/fivecrowns' },
  grandPrix: { label: 'Grand Prix', collection: 'grandPrixRooms', route: '/grand-prix' },
};
