/**
 * wordHuntChat.test.js — Word Hunt rooms have the chat the card games have.
 *
 * "Can we also add a chat room for word hunt like how there is for the card
 * games?" Three things have to be true at once, in three files, or the
 * button is either missing or silently refused: the screens mount RoomChat
 * against the wordHuntRooms collection, the rules have a chat match for that
 * collection, and the privacy page names the room. The room store's id is
 * the code, which is what the screens pass.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const game = fs.readFileSync('src/pages/games/wordHunt/WordHuntFriendsGame.jsx', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');
const policy = fs.readFileSync('src/pages/legal/PrivacyPolicy.jsx', 'utf8').replace(/\s+/g, ' ');

describe('Word Hunt room chat', () => {
  it('IS MOUNTED IN THE LOBBY AND ON THE RESULTS SCREEN, against the room code', () => {
    const mounts = game.match(/<RoomChat roomCollection="wordHuntRooms" roomId=\{code\} \/>/g) || [];
    expect(mounts.length, 'lobby and reveal each mount the chat').toBe(2);
    const lobby = game.slice(game.indexOf("room?.phase === 'lobby' || room?.phase === 'loading') {"), game.indexOf("if (room?.phase === 'playing')"));
    expect(lobby).toContain('<RoomChat roomCollection="wordHuntRooms"');
    const reveal = game.slice(game.indexOf("if (room?.phase === 'reveal')"));
    expect(reveal).toContain('<RoomChat roomCollection="wordHuntRooms"');
  });

  it('has a rule, the same validator as the other rooms', () => {
    const m = /match \/wordHuntRooms\/\{roomId\}\/chat\/\{messageId\} \{([^}]*)\}/.exec(rules);
    expect(m, 'no chat match for wordHuntRooms — every message would be refused').toBeTruthy();
    expect(m[1]).toContain('isValidChatMessage()');
    expect(m[1]).toContain('mayDeleteChatMessage()');
  });

  it('is named on the privacy page with the other room chats', () => {
    expect(policy).toMatch(/Five Crowns, Grand Prix or Word Hunt room/);
  });
});

describe('blackjack table chat', () => {
  // "Can we also add a chat room for blackjack too?" One shared table, so
  // one shared thread, under the same three-file agreement.
  const bj = fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');
  it('is mounted on the table against the one table document', () => {
    expect(bj).toContain('<RoomChat roomCollection="blackjackTables" roomId="main" />');
  });
  it('has a rule, the same validator as the rooms', () => {
    const m = /match \/blackjackTables\/\{tableId\}\/chat\/\{messageId\} \{([^}]*)\}/.exec(rules);
    expect(m, 'no chat match for blackjackTables').toBeTruthy();
    expect(m[1]).toContain('isValidChatMessage()');
  });
  it('is named on the privacy page', () => {
    expect(policy).toMatch(/or at the blackjack table/);
  });
});
