# firestore.rules — the long-form notes

`firestore.rules` ships as source, and Firestore caps a ruleset at 256 KiB.
The file sits within a few kilobytes of that, and most of it is comments,
because the comments are why the bugs here do not come back twice. When a
note grows past what a clause needs beside it, the full story moves here
and the clause keeps a pointer. Nothing is deleted; it is filed.

## rooms — who may write a room, and what

The four room collections (`golfRooms`, `fivecrownRooms`, `grandPrixRooms`,
`wordHuntRooms`) were `allow update` to any signed-in player, whole document.
The host chair and presence stamps were protected (see `roomHostOk`), and
that was it: a player not on turn could rewrite the deck, everybody's hands
and the scores; a passenger in a race could write the results. Rooms pay no
coins - every coin that moves goes through a bounded clause on the player's
own document - so this was accepted for a family as "cheating within the
game". It stopped being acceptable the day the site was about to be posted
publicly.

There is no server to referee a move, so the rules cannot say whether a
move is legal. What they can say is WHO may write WHAT, and that closes
everything except the person on turn cheating their own draw:

- **The host may write anything.** AI turns, the next deal, a kick, the
  rematch, the reveal steps, the race results - all host writes today, and
  the host's own honesty is the remainder that needs a server.
- **A non-host member of a card room** may write only these shapes, each
  of which is a real client write:
  1. lobby bookkeeping - own `ready` and `leftPlayers` entries, and the
     `players` roster only while the room is `waiting` (join, leave);
  2. the move, when `gameState.currentPlayerUid` is them before the write;
  3. during `setup`, a peek at their own two cards - only their own entry
     in `hands` and `setupFlips` may change (and `phase`, when theirs was
     the last peek, and `players`, for the auto-flip handing a stale seat
     to AI);
  4. leaving and coming back - own `leftPlayers` entry plus
     `gameState.players` and nothing else in the game state;
  5. closing - `status: 'cancelled'` with own `leftPlayers` entry (the last
     human out) or `cancelReason` (Five Crowns' five-minute idle sweep,
     which any client runs).
- **A non-host in a Grand Prix room** may write own `ready` and `loaded`,
  and the roster while waiting. `raceStartAt`, `status` and `results` are
  the host's. The live feed (`live/{racerId}`) is writable only by that
  racer, or by anyone for an `ai-` car (the host simulates them; any
  member forging an AI car's position is griefing, not winning).
- **A non-host in a Word Hunt room** may write own `loaded` and `ready`
  and the roster. Phase, round, board seed, the reveal - the host's. Word
  entries were already own-only.

What this does not close, on purpose: a member may still mark another
player's seat as AI (`players` is a list of maps and a rule cannot diff it
per element) and any member may cancel a room. Both are griefing, neither
wins a game, and both were possible before.

The takeover write - `hostUid` alone, allowed only when the current host's
presence stamp is stale - is unchanged and sits outside these shapes.

## users/{uid} — the order of the dispatcher is the 1000-expression budget

Nothing about the order of the `allow update` chain on `users/{uid}` is
load-bearing for correctness: every branch carries its own `hasOnly()`
guard and they are OR'd. It is entirely about which writes can still afford
to reach their own branch under Firestore's 1000-expression budget.

THE MARKET WRITE IS THE CANARY. It matches nothing above it, so it paid
for the whole dispatcher before reaching its branch, and it is the first
write refused every single time this budget is crossed - three times now,
most recently putting Blackjack on the daily gambling ledger. Moving it to
the front costs every other write three cheap `hasOnly()` misses and bought
it the couple of hundred expressions it was short.

THE RESELL GROUP IS THERE FOR THE SAME REASON, one step worse:
`isValidShopResell` builds a catalogue price map, and `hasOnly` admits
subsets, so a sell write (`coins` + `inventory`) was measured against every
earlier clause whose field set it is a subset of and ran out before
reaching its own - "the maximum of 1000 expressions to evaluate has been
reached". Curiously the version that also cleared an equipped slot got
through, because a third field made it FAIL those guards early and cheaply:
a rule that pays out only when you happen to be wearing the thing.

HEADROOM IS MEASURED IN CLAUSES, by padding the chain with clauses that
never match and binary-searching where the market write starts being
refused. It was 46 before the thank-you boxes and 43 after, so a clause
costs a clause and nothing multiplies. Three dozen is room, not comfort:
nothing warns first, and when it goes, every write to every user document
fails at once.

## users/{uid} — a new document is not a loophole

The `allow create` clause pinned `coins`, `winStreak` and `longestWinStreak`
and left the other ~85 names on `protectedUserFields()` free. Those fields
are what every payout clause in the file measures against - and
`allow delete` lets a player remove their own document - so "delete and
re-create" was a way to choose the starting state that every bound is
computed from. The bounds were all sound; `before` was not.

It opened, at least: a million free loot boxes (50,000 coins every three
seconds, for ever - the stock ceiling lives only on the claim path); a
gambling ledger seeded at -1e9, turning the 1,000,000-a-day casino cap into
1,001,000,000; placement watermarks backdated to 1970, leaving twenty
thousand days of prizes owed; the whole cosmetic catalogue including items
deliberately unpurchasable at any price, ready to be sold to real players
on the marketplace; a bonus streak starting at the top of the nine-day
ladder; `auditBase`, which is the control that would have DETECTED all of
the above; and - worst, given who plays this - `photoURL`, which is refused
to the client so that a Cloud Function running SafeSearch is the only route
a picture reaches a profile. That refusal was on update only.

The clause costs nothing on the hot path: Firestore evaluates only the
statements matching the request's method, and a create happens once per
account. `guest` is carved out because `syncGuestFlag`'s `{guest: true}` can
legitimately be the very first write of an anonymous session - and it may
only ever be set TO true, BY a guest, or it becomes a way to shed the flag
that gates every payout.

## blackjack — why the settlement is bounded as well as matched

`isValidBlackjackSettlement` authorises a coin credit by comparing it
against `seats[i].lastNetChange` in `blackjackTables/main`. That document is
written by clients (the table is host-less; whoever ticks drives it), so on
its own "the number matches the table" proves nothing: an attacker could
write themselves a seat with an arbitrary `lastNetChange` and then claim
exactly that. That was a live unlimited-coin exploit, reachable with two
ordinary writes.

Without a server the table cannot be made trustworthy, so the credit is
additionally bounded the same way Craps, Roulette and Slots bound theirs:
scaled to the balance being paid. The multiplier is 120 because the best
per-coin payout at this table is the 21+3 suited-trips side bet at 100:1,
padded for headroom. A forged payout can now at most swing a balance by
that much in one round instead of minting any number at will, and - since
`bal` is the TARGET's balance - nobody can inflate (or drain beyond zero)
somebody else's account either.
