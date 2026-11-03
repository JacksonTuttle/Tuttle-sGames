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

WHERE THE SHAPE OF THE DISPATCHER CAME FROM. There was no dispatcher at
first. Every validator lived behind its own separate top-level `allow
update` statement and opened with its own
`after.diff(before).affectedKeys().hasOnly([...])` guard. Firestore
evaluates `allow` statements in order until one returns true, and
`diff()`/`affectedKeys()` are not free — so with ~18 statements each
re-running that computation from scratch, a write that only matched a clause
near the bottom (a shop purchase, say) paid for every earlier clause's full
diff-and-guard first. As games were added the cumulative cost quietly
crossed the 1000-expression budget, and every write to every user document
started failing with permission-denied — including the admin bypass at the
very bottom, which never got a chance to evaluate.

The fix is the shape the file has now: `affected` is computed ONCE in
`isValidUsersSelfUpdate()` and threaded into each validator as a parameter.
Which is why a validator in there does NOT re-check that the write touches
its own fields — the caller has already done it, and putting the guard back
is putting the bug back. The rules file says so where the validators start.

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

THE FOUR NARROW CLAUSES (blackjack settlement, friend-list edit and the
other single-`hasOnly` self-writes) sit ABOVE the dispatcher for the same
reason: each is one `affectedKeys().hasOnly()` against a short list, so an
ordinary self-write pays four cheap misses to get past them, which is a
rounding error next to a write that matches nothing paying for ~25
branches with cross-document reads before reaching its own clause. No
clause was failing that way when they were moved; it was headroom, not a
repair.

HEADROOM IS MEASURED IN CLAUSES, by padding the chain with clauses that
never match and binary-searching where the market write starts being
refused. It was 46 before the thank-you boxes and 43 after, so a clause
costs a clause and nothing multiplies. Three dozen is room, not comfort:
nothing warns first, and when it goes, every write to every user document
fails at once.

THE PLAIN PROFILE EDIT IS DELIBERATELY LAST, and it is the largest single
saving in the chain. A display name, an avatar, anything not on the
protected list — allowed for members and guests alike, which is why it sits
outside the members-only block. It used to be FIRST, and that was expensive
in a way nothing about it looked: `protectedUserFields()` is a list of about
eighty names and it is BUILT every time that line is evaluated, so every
write in the app, including every one that went on to match a game branch
below, paid eighty expressions to find out it was not a profile edit.
Against a hard ceiling of a thousand per request that is a twelfth of the
whole budget, spent on the answer "no". Moving it last costs a real profile
edit the walk down the chain of cheap `affectedKeys()` misses above, and
gives every game write those eighty expressions back — which is what the
golf tournament branch, the last and therefore the poorest, was short of
when the placement ledger was added. The clause also bounds the name's
length at forty: nothing did, and forty is room for any real name and no
room for a paragraph in a leaderboard row.

THE GOLF TOURNAMENT IS THE LEANEST BRANCH IN THE DISPATCHER, on purpose.
The ordinary placement shape (three counters, exact payout arithmetic) was
written first and MEASURED, and it tipped `users/{uid}` over the
1000-expression budget — the marketplace escrow write started failing,
which is the same breakage this file has seen twice before. One branch in
and one out fitted, so the cost had to come out of this branch rather than
out of somebody else's. What is left is the two invariants that actually
matter: the watermark must STRICTLY ADVANCE, so a tournament can be settled
once and never again, and the credit is capped at what a single tournament
can possibly owe one player — the championship plus the cut, which is the
largest legal payout there is.

WHAT THAT GIVES UP, said plainly: the rule no longer checks that the amount
matches a real placement, so a crafted write could claim 260,000 for a
tournament it lost. That is the same trust model as every other placement
there — they are all self-reported, and what bounds them is the watermark
rather than the arithmetic — but it is one clause weaker, and the number
behind it is the biggest in the game. The client settles ONE tournament per
write so the cap is a real bound rather than a formality.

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

## loot boxes — a paid box can never leave you with more coins than you started

> The clause's own comment is now a pointer here. What it said, kept in full:
>
> `dCoins <= 0` bounds what an open can PAY and says nothing about what it must
> COST — and zero is inside it. So a write that granted `frame_seraphim`, a
> 3,000,000-coin cosmetic, and moved no coins at all was legal, once every
> three seconds. That is the whole catalogue — Eternal, Mythic and Dark Matter,
> which `shopItemPrices()` deliberately omits precisely so it can never be
> bought — for free. The answer is six comparisons and not a price table:
> naming the item's own price would need `shopItemPrices()`, 199 entries, which
> has already taken this path past Firestore's 1000-expression ceiling once and
> broke every item grant in the game. The BOX prices are six numbers, and an
> open is one of six things or it is not an open.

`isValidLootBoxOpen` used to read `dCoins >= -1500000 && dCoins <= 3000000` -
the dearest box's price at one end and the dearest box's reward CEILING at
the other. Nothing anywhere required the two to be related, and nothing
required an item to be granted at all, so the cheapest exploit in the whole
app was a bare `updateDoc` that bumped `lootOpens` by one, set
`lootLastOpenAt` to the server clock and added 3,000,000 coins, granting
nothing. Once every 3 seconds, forever: sixty million a minute out of a
browser console.

It cannot be fixed by checking the payout instead. The only write that can
pay coins is a DUPLICATE, and a duplicate is the one outcome that names
nothing: the inventory does not change, so there is no id in the write for
a rule to price. Pricing it would need `shopItemPrices()`, which is 199
entries and already blew this path past Firestore's 1000-expression ceiling
once. There is no check available here. There is only a bound.

So the bound moved into the game. `rollLootBox` now refunds a duplicate at
`min(item.price, tier.price)` rather than the item's full price, which makes
"a paid open never pays out more than it cost" true of the game and
therefore checkable as `dCoins <= 0`. That is a real nerf: on a tier you
have COMPLETED - the only state that can still produce a duplicate at all,
because `reachUpItems` hands over a missing item otherwise - a lucky
duplicate used to be able to pay back more than the box cost. It no longer
can. The trade is that a loot box has stopped being a coin faucet of any
size.

## slots — the grand tier is no longer a client write at all

It used to be `isValidJackpotGrandWin`: the client wrote itself the live
pot's amount, reset the pot, and the rule bounded it to one win a day. That
was the hole the 2026-09-14 sweep could not close from a rule. The pot
climbs to 25,000,000 and the daily gambling ledger caps a day at 1,000,000,
so the grand tier could not sit under the one bound that cannot be
compounded past - and a rate bound cannot tell a forged "five diamonds"
from a real one, because both are just a browser saying so. Any player who
wrote the claim was paid the pot, once a day, for ever.

So the browser no longer decides it. The `rollSlotsJackpot` Cloud Function
draws the tier, pays it with the Admin SDK (which bypasses these rules),
and resets the pot - and `slotsGrandWins`/`slotsGrandAt` stay on
`protectedUserFields` with no self-update clause, so a client write of them
is refused outright. See `functions/lib/slotsJackpotRoll.js`.

The stake the server's draw is paid for: a free draw would be a free
lottery ticket at the pot. So the phone takes the spin's cost BEFORE
spinning, in `isValidSlotsBet`, and the function refuses to roll unless the
stamp it writes there is newer than its own last roll. `slotsLastBet` is
the base bet the odds scale on, and the debit must be at LEAST that
(`dCoins <= -bet`): a boost or a bought feature costs more than the bet, an
ordinary spin exactly the bet, and none can claim a higher bet than the
coins that actually left. It rides the daily gambling ledger like every
other casino write - a stake is a loss, so it only ever pulls `gambNet`
down.

## rooms, second pass — what the review of the first version found

Three shapes in the first version let a non-host change a game's outcome,
and each is now pinned by an emulator case:

- The setup peek allowed any change to your own `hands` entry, which is a
  re-deal of any six cards you like. Now each of the six cards may change
  only in `faceUp`, the entry must already exist and keep its size, and the
  phase is the host's to move (a host effect advances setup -> playing).
- The leave shape allowed any change to `gameState.players`, which removes
  rivals (golf's winner is the minimum over that list) or renames them. Now
  the seats must be the same people in the same order with the same names,
  and only your own entry may change at all.
- Word Hunt's roster was writable at any phase, and a dropped rival forced
  the reveal before they submitted. Now the roster changes only in the
  lobby, and only by joining (appended last, under your own uid) or leaving
  (one fewer, a subset). The card and race lobbies got the same
  join-or-leave shape. A leaver mid-round takes only their own flags.

Still open, and stated bigger than before: the player ON TURN may replace
the whole game state - every hand, every score, the turn back to themselves
- and in Grand Prix a racer may write their own finish time. Both are the
person on turn cheating their own game, and both need a server.

## rooms, third pass — what the review of the second version found

- **A second seat for yourself.** The join branch asked only that the
  appended entry carried your uid, never that you were not already seated.
  The host deals from that roster, `hands` is keyed by uid so you get one
  hand, and `nextPlayerUid` finds your FIRST seat by `findIndex`, so with
  seats `[H, V, M, M]` the turn after M is M again: two draws per lap in a
  game where lower is better, from a lobby write, before a card is dealt.
  Now joining requires that none of the eight possible seats already
  carries your uid (`unseated(b, i)`, unrolled, because a rule cannot
  loop) and that the roster is under eight. Word Hunt's version of the
  same write only let one person start a "friends" round alone.
- **A kick from the lobby.** The leave branch asked for one fewer entry
  and a subset, never that the entry gone was yours, so any member - or
  anyone with the six-character code - could remove players from a lobby
  one write at a time. Grief, not a win, but the fix is one clause: the
  single entry in `before.removeAll(after)` must carry your uid. Every
  non-host lobby leave in the clients (Golf, Five Crowns, Grand Prix, Word
  Hunt) filters out only its own uid; the host's kick is a host write.
- **The peek ran backwards.** `card(i)` let `faceUp` move in either
  direction and nothing bounded `setupFlips`, so a member could hide their
  two revealed cards from every opponent's screen, swap which card shows,
  or hold their count under 2 and park the room in setup for ever (the
  host's advance effect waits on every seat). Now a card that was face up
  stays face up, and the flip count must equal the number of cards
  showing - the client's invariant, since a deal lays every card face
  down and each flip, manual or auto, raises both by one. A count that
  runs ahead (2 with nothing showing, which would start play with nothing
  revealed) is refused by the same equality.

Still accepted, still stated: any member may cancel a room; a member may
seat themselves under any display name (the lobbies render a
writer-supplied name; room chat looks names up from `users/{uid}`); the
player on turn and the racer's own finish time need a server.

**Word Hunt's `revealSeen` (2026-09-17).** A fourth own-key map beside
`loaded` and `ready`: each phone marks that it has reached the reveal, and
the host holds the first step until everyone who loaded the round has, or
eight seconds pass. It exists because the host's step timer used to start
the moment the host's own screen got there, and a phone a few seconds behind
arrived to find the room on its last step. Same shape as `loaded`, same
rule: yours to write, nobody else's; the host resets it with the reveal and
with the next round.

**perfSamples: the read the monitor cannot do without (2026-09-20).** "It
seems like the speed test only always says '1 player'?" — it did, and the
panel was right. `perfSamples` was `allow read: if isAdminEmail()`, which
reads as obviously correct for a per-player record of when somebody was
using the app. But perfMonitor keeps each metric's WORST reading for the
day, so before it can beat a maximum it has to know it, and every session
does a `getDoc` of its own day's document. On every phone but the one
admin account that read threw permission-denied, the monitor's catch
swallowed it as an ordinary Firestore hiccup, and the write never
happened. The collection had one player in it because one account could
complete a write.

Exactly the fault `gamePlays` had first, and it is worth keeping both
fixes side by side because they are different: gamePlays only needed
`total + 1`, so it dropped the read for an `increment()` transform and the
rule stayed admin-only. That answer does not exist here — Firestore has no
max transform — so the rule moved instead: `get` is allowed on YOUR OWN
document, matched by the uid in the id, and `list` stays admin-only so
nobody can sweep the collection. A player reading back their own launch
timings is their own data; enumerating everybody's is the thing the
admin-only read was actually protecting.

The lesson generalises past both: **a client that reads before it writes
needs a read rule, and when it does not have one the failure is silent and
looks like no data rather than an error.** Any new collection whose writer
does a getDoc first should be checked for this, and any rule that narrows a
read should be checked against every client that writes to it.

**The prestige milestone bonuses (2026-09-30).** Asked for as a ladder of
its own: 25M at prestige 100, 50M at 200, 100M at 300, 150M at 400, 250M at
500 — 575,000,000 across a full climb. That is more than every other faucet
in the game put together, and far more than the grand slots jackpot, which
was moved to a Cloud Function for being too big to bound at 25M. So the
first question was whether a browser may ask for it at all.

It may, and the difference from the jackpot is the whole argument. The
jackpot could not be bounded because **the thing that decides the prize is
invisible to the rules** — a rate limit "cannot tell a forged five diamonds
from a real one", so all a rule could do was let one through per day and
hope. Nothing about a milestone is invisible. The prize is decided by the
turtle's PRESTIGE LEVEL, which lives on `turtles/{uid}`, and these rules
already govern every increment of it: `isTurtlePrestige` lets it rise by
exactly one, only from four tracks at rank ten, and each of those ranks is
gated on coins that turtle actually brought home (`rankGate`, which itself
scales with the level). Level 100 is not an assertion a client can make —
it is a hundred full climbs the rules watched happen, one write at a time.

**Three bounds, and none of them is a check on a claim:**

- the **watermark** (`ttBonusThrough`) must strictly advance, so a milestone
  pays exactly once and replaying the write changes nothing. The same shape
  placement prizes already use;
- the **amount is pinned to the milestone**, so the only freedom a forger
  has is which one to take — and taking a high one burns every lower one
  with it, because the watermark only moves up. Claiming 500 first forfeits
  the other 325M;
- **`getAfter`**, not `get`, so the level is read as the batch LEAVES it.
  That lets a hundredth prestige and its bonus land in one batch, which is
  the ordinary case; and because a batch is refused as a whole, a forged
  prestige jump (0 → 100 in one write) is refused by `isTurtlePrestige` and
  takes the bonus down with it. There is a case for exactly that.

**What is accepted:** an admin can already grant coins outright, so this
adds nothing there. And a player who skips a milestone loses it — the rules
do not require claiming in order, only that the watermark advances. The
client is what makes sure nobody skips (`nextPrestigeBonus` returns the
LOWEST unpaid milestone, so two missed while offline are collected in turn).

The amounts are literals in both `firestore.rules` and `turtleRanks.js`,
because a rule cannot import. `prestigeBonusRules.test.js` reads them back
out of the ruleset and fails if the two ever drift.

**The two write-once logs (moved here 2026-09-30 to buy ruleset room).**
`coinLog` and `clientErrors` are both append-only lines a player writes about
themselves, and the reasoning for both had outgrown its clause.

**Coin log.** One immutable line per coin movement; feeds the admin Coin
Tracker. Payouts are client-rolled, so the rule holds the SHAPE of a line —
own uid, server time, sane numbers, write-once — not its truth. What makes it
worth having anyway is that casino lines sit beside `gambNet` on the user
document, which IS bounded: a ledger that moved further than its lines is a
discrepancy neither side can forge alone. See the header of
`src/utils/economy/coinLog.js`.

**Client error reports.** The app reporting its own faults, read by an admin
panel in Settings (`src/utils/errorLog.js`). ADMIN-ONLY TO READ, because a
line carries the writer's uid. Any signed-in player may create one, so again
the bound is on shape and size rather than truth — a line cannot be large,
attributed to somebody else, or backdated. The VOLUME bound is the client
throttle in `errorLog.js` and is deliberately **not** claimed in the rules:
rules cannot count writes, and the realistic flood is not malice but a render
loop throwing sixty times a second because of the very bug the log exists to
report.

**The placement watermark (moved here 2026-09-30 to buy ruleset room).**
`placementMarkOk` is the shared shape behind every "N unsettled days of
placements caught up in one write" function — Daily Golf, Weekly Golf, Daily
Racer, Daily Word Hunt. Same win/2nd/3rd bump, same exact-payout match, same
watermark rule, parameterised by field names and payouts so the logic and its
expression cost exist once.

**Why "it must advance" was not a bound.** A prize is payable once because
the paying write moves a watermark forward on the player's own document. That
check used to be `after > before` on a STRING — and `"2026-08-23a" >
"2026-08-23"`, so the same day's prize could be paid again on every write,
without limit, across all five watermarks (daily golf, weekly golf, racer,
Word Hunt, tournament), at up to 260,000 coins a write.

Now the mark must be a real calendar date, not in the future by the SERVER's
clock, so its value set is the calendar rather than every string that sorts
high. Every watermark is already a `YYYY-MM-DD` (dailies the day, weekly its
Monday, tournament its cycle start). It is compared with `<=` today on
purpose: the client stamps a CHICAGO date and the rule has UTC, which is
never behind it, and the settle sits in a `catch` that returns null — so one
day too strict reads as players silently not being paid.

This bounds SHAPE, not rate. A walk forward one real day at a time is still
possible, which is exactly why the daily ledger exists alongside it: the
shape makes the walk finite, the daily ceiling makes it slow and small.

## turtle roads — two almost-identical lists, and the coins they minted

`turtleRoads()` is one list used by two clauses: `isTurtleQuestStart` (a
quest may only be started on a road that exists) and the `battles/{id}`
create clause (a receipt may only name one). It used to be two literal
lists, and this is what that cost.

**The drift.** The quest list was kept current as roads were added. The
receipt list was not: it still read `['short', 'day', 'long', 'epic']` after
the Reef Run, the Trade Winds and the Deep had shipped, so a receipt naming
any of those three was refused.

**Why a refused receipt mints coins rather than losing them.** The two
halves of a road robbery are separate writes on purpose — the spoils go on
the winner's own user document under `ttBattleAt`, bounded by the same
ceiling as an ordinary haul, and the receipt in `battles/{id}` is what
records the debt. `unsettledFor` on that receipt is what the victim's "what
do I owe" query matches on, which is a single equality filter because this
project ships rules but no indexes. `recordBattle` is wrapped in a
`try/catch` that logs and carries on, deliberately: a failed receipt must
not cost the winner a haul they legitimately earned. Put those together and
a refused receipt means the winner is paid, the loser is never billed, and
the difference came from nowhere. On three of the seven roads a battle can
happen on, for as long as those roads had existed.

**Why the grand roads are on the list too, even though nothing writes them.**
`encounterChance` is 0 for a grand road — nobody is out there, which is what
keeps `MAX_STEAL` where it is — so no honest client ever writes a grand
receipt. They are on the list anyway because "two lists that are ALMOST the
same" is the exact shape that caused this. The `amount` ceiling is the same
whichever road the receipt names, so admitting a road nothing will name buys
nothing for an attacker and removes the chance to get the list wrong again.

**What holds it now.** A test reads `turtleRoads()` back out of
`firestore.rules`, asserts it matches `QUEST_TIERS` exactly, and asserts
both clauses call the function rather than carrying a list. The emulator
suite also creates a receipt on every ordinary road, because "the rules
mention this id somewhere" was the assertion that let the drift through —
`'reef'` did appear in the file, in the other clause.

### The grand roads' own ceiling, and why it is not just a bigger quest

`isValidGrandQuest` is the biggest ceiling in the game and it has a stamp of
its own (`ttGrandAt`). The clause in `firestore.rules` now points here; this is
the argument that used to sit above it.

**Why not fold it into `isValidTurtleQuest`.** A rule sees a coin write, not a
road; it cannot tell a three-day haul from a two-hour one. Folding the grand
roads in would have meant raising *that* ceiling from 197,250 to 2,367,000 —
and that is the ceiling a forger can claim every eighty minutes. Twelve times
more, eighteen times a day, for every account in the game, bought in exchange
for a road most players walk once a week. The whole point of a separate stamp
is that the big number gets a clock to match it.

**The cooldown is the security**, and it is the shortest a grand road can
legitimately take: 36 hours at full Speed is 24 hours 29 minutes. Two things
have to be true for that to hold, and both are enforced on the client rather
than in the rules, because rules cannot see a turtle's Speed — grand quests
refuse the daily wheel (twelve hours off a 36-hour road would halve this), and
one cannot be started while another is running.

**One ceiling for both the haul and the rescue.** A grand quest pays exactly
once — either he came home with it, or he was taken and picked his way out —
so a second clause would buy nothing and cost expressions in a file that has
already been over its budget once. The number is the rescue, which is the
larger of the two.

**What this costs, stated plainly:** about 2.3 million a day to a forger, on
top of what the ordinary clauses already allow. That is roughly half of what
the six-hour escape clause already permits, and it is the price of the feature.

## slots jackpot — the pot's daily growth is a step, not a catch-up

`isValidJackpotGrowth` allows one fixed step of 150,000 a day. It used to
allow any positive multiple of 25,000 up to the ceiling, which meant a
single write could take the pot from its base to 25,000,000.

That catch-up shape was borrowed from the placement settlements, where it
is safe because the watermark it advances lives on the player's OWN
document and pays out once. Here the "watermark" was a date string the
writer chose, on a document everybody may write, so it bounded nothing at
all.

With `lastGrowthDate` pinned to the server's day and required to strictly
advance, the pot can move at most once a day — so the step can simply BE a
day's growth and there is nothing left to catch up.

**What that costs.** A stretch where nobody opens Slots no longer accrues:
the pot grows 150,000 on each day somebody plays rather than 150,000 for
each day on the calendar. For a game played most days that is the same
number, and it is the difference between a bound and a suggestion.

**The duplicated literals.** 150,000 is `JACKPOT_GROWTH_PER_DAY` in
`src/utils/slotsJackpot.js` and 25,000,000 is `JACKPOT_CAP`. Rules cannot
import, and a mismatch would mean every growth write is refused for ever,
silently, inside that file's `catch` — so `gameLogic.test.js` reads the
rules file and fails the build if the two drift apart.

## funStreaks — the for-fun arcade's forever record

"Play the mini games for fun, over and over, with a leaderboard of most in
a row — a forever record." One document per player, holding one number.

**Its own collection, not a field on `users/{uid}`.** That document sits at
Firestore's 1000-expression rule budget; adding a branch there has broken
an unrelated write three times, and nothing about a mode that pays nothing
is worth spending the last of it on. In its own block it costs the rest of
the file nothing.

**Nothing in this mode is payable** — not a coin, not a token, not a chest.
See `funArcade.js` for why that is the whole design rather than a first
version: the trials decide the biggest ordinary payout in the game during a
rescue, and the only thing between a player and that payout is that a
rescue needs a capture first. A for-fun mode that paid would be that payout
with the wait deleted, and no ceiling could tell the two apart. So these
clauses protect the BOARD being worth reading, not the money, and they are
sized for that.

**The bound is the STEP.** A leaderboard is self-reported — the client
decides whether a trial was won, and no rule can see a minigame. So `best`
may rise by exactly one per write, never fall, and each write carries the
server's own stamp, which must strictly advance. A record of N costs N
round trips rather than one forged number, and a ceiling of 500 stops a
scripted run putting something silly on a family's board.

**Deliberately no cooldown between those writes.** It is the obvious second
bound and it would refuse honest play: Odd one out and Slip past him have
no ready beat and can be answered in a few hundred milliseconds, so a fast
player really does finish trials quicker than any interval worth writing
down. This repo has shipped that mistake twice — a 122ms catch window and a
six-hour wait nobody could clear — and a bound that costs real players in
order to inconvenience a forger who wins nothing is a bad trade.

**The row holds a uid and a number and nothing else** — no name, no photo.
Those are read from `users/{uid}`, which another player cannot write. The
same shape room chat had to be rebuilt into after a message could be posted
under somebody else's name and face.

**Nobody deletes a forever record, including its owner** — "forever" is the
feature. An admin can, for the same reason an admin can everywhere else
here: somebody has to be able to clear a wrong row.

## blackjack — a stranger may pay you, a stranger may not take from you

The settlement clause on `users/{uid}` cannot demand a self-write: the
table is host-less, so whoever ticks settles every seat.

It used to demand nothing else either, and the table it checks the payout
against is written by clients too. So **any signed-in person could write a
table holding a seat with somebody else's uid and a `lastNetChange` of
minus their whole balance, then write that balance to zero.** Two ordinary
writes to empty anybody's account, and neither of them looked unusual.

The fix is `request.auth.uid == uid || newCoins >= oldCoins`: a stranger's
write may only ever increase your balance.

**What that costs.** A player who loses a hand WITHOUT busting and closes
the app before the payout phase escapes that loss, because only they can
now apply it. The window is a few seconds, and a busted hand — the common
way to lose — is already taken the instant it busts
(`isValidBustSettlement`). Much the smaller hole.

**Measured on the real balance movement, not on `dCoins`.** `dCoins` is
taken against `base`, which has an already-deducted bust added back into
it, so a busted round reads as `-bet` on a write that moves no coins at
all. Gating on that would refuse the ordinary write the ticking client
actually makes, and a refused write on a shared table is how it wedges.

---

## `isValidGamblingRoll`: why craps and roulette pass `maxWin == 0`

**From the in-app error log, 2026-09-29, one player, build 2.123.6.0, route
`/roulette/table`:** `roulette payout refused: Missing or insufficient
permissions`.

Two things in that one line narrow it a long way. It says **payout**, and
`reportRefusedSettlement` only says that for a POSITIVE delta — so a player
won and was not paid, which is the single worst failure this app has: the
wheel says +1,200,000, the balance does not move, and nothing on screen
admits it. And it carries **no "(daily gambling ledger at its cap)" note**,
which the client appends whenever its own read of `gambNet` says the day is
spent. So the ledger was not what refused it.

### Reproduced against the emulator

A roulette settlement went through five bounds. With a balance of 5,000,000
and the day's net at **−600,000**:

| Win | Verdict | Why |
|---|---|---|
| +1,200,000 | **denied** | `dCoins <= maxWin` (1,000,000) — and nothing else |
| +900,000 | allowed | under the same clause; the boundary is exactly there |

The balance bound (`bal * 40 + 5000` = 200,000,005) was nowhere near it, and
the ledger would have landed at **+600,000**, comfortably inside the
1,000,000 cap. Only the absolute per-settlement ceiling refused it.

### Why that ceiling was wrong for these two games

It was never a machine limit. Slots' 250,000 is `MAX_WIN_MULT (500) ×  the
largest bet the machine offers (500)` — a figure derived from the paytable,
which no legitimate spin can exceed. Craps and roulette **have no maximum
bet at all**: total at risk is bounded only by the player's own balance,
which is precisely what the `mult` term is for. So no fixed number describes
their largest honest win, and the 1,000,000 that was there was the daily cap
copied into a second place.

Copied, it is redundant while the day's net is positive — `gambleLedgerOk`
already enforces `prior + dCoins <= cap`, which is a *tighter* bound. It only
ever becomes the binding one when `prior` is **negative**, and then it refuses
a win the ledger has room for. The audience it caught is therefore exactly:
somebody who is down on the day and finally hits a big number. With a 1,000
chip and a 35:1 straight-up, 29 clicks is enough to be in that range.

### What is and is not loosened

Nothing about the day. `gambleLedgerOk` still holds the day's NET gain to
`dailyGamblingCap()` however many writes arrive and however fast, and that is
the bound that cannot be compounded past — the whole reason the ledger was
built. A single write is still bounded against the balance by `mult`. What is
gone is a third bound that duplicated the first at the same number and, in the
one case where it differed, was wrong.

Slots keeps its 250,000, and must: that one is not borrowed from the ledger,
and giving it the ledger's headroom would admit a spin the machine cannot
produce.

---

## `wordHuntRooms`: `left`, and the roster the ready gate reads

**Reported as:** "If people join Word Hunt and then some people leave, it will
still expect them to ready up before starting the next match. So if I start a
game with 5 people and play the first round, at the end of the first round one
person leaves, we can not start another game til all 5 ready up... but we
don't have 5 anymore."

A member may write `players` **only while `phase == 'lobby'`** — the clause has
been that way since rooms were locked down, because mid-round a dropped rival
forced the reveal before the people still playing had submitted. The end of a
round is `reveal`, not `lobby`, so that is precisely where the roster write was
refused and precisely where people actually leave.

So `leaveRoom` deleted their `ready` key, deleted their entry, and left them on
`players`. `allReady` reads every current player's key, the departed one's was
gone and never coming back, and the only way out was the host closing the room.

### It was also the "tallying up the words" fault

Same write, second symptom: **"if the tallying up the words is displaying for
too long, it will not show everyone's score and only show the one person's
score."**

The reveal is built from the entries the host NAMED when it opened
(`revealUids`). `leaveRoom` deleted the leaver's entry unconditionally, so
every other phone was suddenly missing a **named** entry that would never
arrive — `revealReady` goes false, the screen says TALLYING UP THE WORDS, and
`TALLY_GRACE_MS` later it gives up and rebuilds from what it has left, which is
one player playing alone. The step list shrinks under everybody's counter at
the same moment.

`revealReady` has a guard for exactly this — "a named uid that is no longer in
`players` is dropped from the wait" — and it could never fire, because the
leaver was never taken off `players`.

### The fix

`left.{uid}` is an **own-key** write, which the member clause allows in every
phase. The screen filters `players` through it in one place, so the ready gate,
the "waiting on N of M" count, the reveal barrier and the faces all follow with
no further changes.

And the entry is **kept when the phase is `reveal`**: by then the round is over
and those words are a record of it, belonging in the steps and the final table
whether or not the person who typed them is still in the room. `beginRound` and
`nextRound` clear every entry when the next round deals, so keeping it leaves
nothing behind.

### Rejoining

A player who comes back clears their own flag on arrival (same own-key write),
so `left` never makes a ghost of somebody who is present. The roster is the
truth about who is in the room; this is only how a leaver reaches it from a
phase where they may not touch it.

## coinLog: an admin could move coins and could not log it

The report: *"the log system isn't showing everything for the coins."*

`coinLog` create required `request.resource.data.uid == request.auth.uid` —
write a line about yourself and nobody else. For a player that is exactly
right: a line is what a client *said* happened, and letting one client write
lines about another would let anybody forge a spend onto somebody else's
history.

For the admin it pointed the wrong way, and four writes fell straight through
the gap. `adminGrantCoins`, `adminResetCoins`, `correctPlayerCoins` and
approving a custom-tag request all log under the **target's** uid, because the
question the line answers is "where did *their* coins come from". Every one of
those was refused, silently — `logCoins` swallows its own failures by design,
since a bookkeeping write must never cost somebody their payout.

So an admin could already write any balance (`allow update: if isAdminEmail()`
on `users/{uid}`, which is what the Coin Tracker's Fix button and the grant
controls in Settings use) and could not write the line that recorded it. The
one faucet in this app with no ceiling at all was also the only one that left
no trace.

### Why `|| isAdminEmail()` adds no power

It is worth being explicit, because loosening a create rule normally is a
concession. This one is not:

- An admin can already set any `coins` value on any user document. A log line
  grants nothing they did not have.
- `isAdminEmail()` checks `email_verified` **and** the owner's exact address,
  both set by Google after a round trip to the inbox and neither assertable by
  a client. It is the same gate that already guards reading this collection and
  pruning it.
- The write is still shaped by every other clause: the key set, server time,
  the amount and stake ranges, the string lengths. An admin may write a line
  about anybody; they may not write a line of any shape.
- It is still write-once (`allow update: if false`).

### What it buys

The balance audit rebuilds an expected balance as `auditBase + every line
since`. A grant with no line behind it is, to that arithmetic,
indistinguishable from coins appearing out of nowhere — so the admin's own
corrections were reported back to them as findings, and the Fix button beside
such a row offers to undo a grant that was deliberate. The line is what closes
that loop.

And it keeps the posture the rest of this file is built on: the point of
`AUDIT_SOURCE` existing at all is that *"an admin quietly moving somebody's
coins is precisely what this page exists to surface, and it does not stop being
that when the admin is doing it for a good reason."* Until now it could not.

## the easter egg attempt log

`eggAttempts/{uid}` is one row a player, listable only by an admin: the
farthest of the three steps of the easter egg they have reached, when they
last reached one, and how many times. It exists because the egg is otherwise
completely silent — the only trace a run ever left was the payout on the
eighteenth tap, so "has anybody even been trying?" had no answer at all.

**`best` is the browser's word for it, and that is only safe because nothing
is paid on it.** There is no server watching the taps; a player who wanted a
row saying they reached step 3 could write one. What makes that merely
pointless rather than dangerous is that the prize is bounded somewhere else
entirely — `claimEasterEgg` reads `eggFoundAt` off the user document inside a
transaction and never looks at this collection. A forged row buys a line in
an admin's curiosity list and nothing else.

That is a property to keep rather than an accident to rely on. **The day a
payout, a leaderboard, a badge or a prize consults this collection, a forged
row becomes money**, and the fix at that point is not a tighter rule here —
no rule can referee eighteen taps — it is to move the decision to the server
the way the grand jackpot and the egg itself both had to.

### `get` is self-or-admin; `list` is admin. It shipped admin-only and logged nobody.

The first version was `allow read, delete: if isAdminEmail()` and nothing
else, which reads as exactly what was asked for — "only for admin to see" —
and killed the feature for everybody but the admin.

`recordEggStep()` **fetches the row before writing it.** It has to: the rule
refuses a `best` that falls, so the client needs the stored watermark to avoid
writing under it. That fetch was refused for every non-admin. The module
swallows its own failures on purpose — the player is mid-sequence on a
one-minute clock and a logging failure must not cost them the egg — so the
refusal was silent, no row was written, and the panel showed one hunter (the
admin, who could read) while a second person had genuinely reached step one.

Three things made it look verified when it was not:

- Every emulator case tested ONE operation. The feature is two, in order.
  There is now a case called "what the client actually does, which is read and
  then write" that performs the sequence as a non-admin.
- One of those cases **asserted the bug as a requirement** — "a player can
  read their own row" expecting `denied`. It passed. A test can encode a
  mistake as confidently as it encodes a rule.
- The unit tests mock `getDoc`, so the refusal could not exist there.

The fix splits the operation rather than widening it. Firestore judges `get`
and `list` separately: `get` is now self-or-admin, so a player may fetch the
single document that is about them and that their own phone wrote, and `list`
stays admin-only. Enumerating the collection IS the log, and that is the thing
"only for admin to see" was about; fetching your own row tells you what you
already did.

The client also no longer treats a failed read as fatal. It falls through with
no watermark and attempts the write anyway, which is safe because the rule is
the real watermark — a `best` that would fall is refused by the server. A read
that failed is not cached, so the next step retries it rather than writing the
session off.

What the rules *do* bound is the shape, so the log cannot be turned into
storage or into a lie about somebody else:

- The doc id is the writer's own uid, so nobody writes a row about anybody
  else. Guests are refused (`!isGuest()`) — their accounts are thrown away
  when the tab closes, and a log that fills with rows nobody can put a name
  to is a log nobody reads.
- Exactly three fields, `best` an integer 1..3, `at` the server's own
  `request.time`. No free-form strings, so a row cannot carry a payload.
- **No name is stored.** The admin panel looks the player up from
  `users/{uid}`, which another player cannot write. Denormalising a name in
  here would be the same hole room chat had, where a message could be posted
  under somebody else's name and face.
- `best` may never fall, so the farthest really is the farthest, across
  sessions and devices.
- `tries` must rise by exactly one per write, so the count is of
  step-reaching runs rather than of writes. Without that it would be a
  counter a player could spin.

The writes come from `src/utils/eggAttemptLog.js` at a step boundary only —
at most three a run, and none at all until five deliberate taps of one
button, so an ordinary player who never goes near the egg never writes here.

## the rules' day and daylight saving

Five daily bounds key on "did the previous claim happen today?" — the daily
bonus, the challenge claim, and the golf and Word Hunt ledgers — and they ask
it of a SERVER STAMP rather than a date string, because the 2026-09-14 sweep
found every one of them comparing a day the writer supplied on both sides.
Shipping a fresh string with each claim reset the running total to zero and
the cap bound nothing: the tiger's 75,000 a day became 50 coins a second
forever, and the AI raid's 12,000 became 3,750 a minute. That is why
`sameDayAsLastClaim` and `sameCentralDayAsLastClaim` read `request.time` and
the stored stamp, and why every clause using them also requires
`request.time == after[stampField]`.

Asking it in **Central** is the part that keeps going wrong, because rules
have no timezone table. `centralDayStr` subtracts a whole number of hours
from UTC and `rulesDayKey()` in `src/utils/dayKey.js` mirrors it exactly —
it has to, or the client computes "my total from today" differently from the
rule and a legitimate write is refused in whatever hour the two disagree.

### The flat five hours, and the day it cost

It was `dayStr(t - 5h)`, with this written next to it:

> FIVE HOURS, NOT SIX, deliberately: Chicago is UTC-5 in summer, UTC-6 in
> winter, and rules cannot convert. Five is exact in summer and up to an hour
> EARLY in winter; six would be up to an hour LATE in summer, and late refuses
> a legitimate rollover — the bug being fixed. Early only releases the guard
> sooner.

**Half of that is right.** Early *is* harmless for a running TOTAL: the bucket
boundary just sits an hour before midnight, and any 24 hours still holds
exactly one bucket, so nothing leaks.

It is not harmless for a ROLLOVER, which needs the two days to **differ**. At
UTC-5 in winter the rules' day turns over at 23:00 Central. A daily challenge
claimed at 23:30 therefore lands in *tomorrow's* bucket, and the next
morning's rollover compares as the same day and is refused — and stays refused
until 23:00 that night. Claim in that hour and you lose the whole of the next
day's challenges. Every night, all winter.

Nothing in the suite could see it. Every case was written and runs in summer,
where a flat five is exact; the rollover test went red on 2 November 2026, the
day after the clocks went back, having passed since the day it was written.
Its failure message mentioned the 1000-expression budget, which is a red
herring the `attempt()` helper already documents: a denial reports every
clause's verdict, so a correctly-refused write still names clauses that could
not be evaluated afterwards.

### What it is now, and where it is still wrong

The offset comes off the UTC month: **five from April to October, six
otherwise.** A month number cannot say "the second Sunday in March", so there
are days it is knowingly an hour out, and they are pointed in the harmless
direction on purpose — **late delays a rollover by an hour; early loses a
day.**

| | |
|---|---|
| Apr–Oct | five, exact |
| Nov–Feb | six, exact |
| 9–31 March | six, an hour LATE (the clocks went forward on the 8th) |
| 1 November | six, an hour LATE (they go back at 2am that morning) |

`dayKey.test.js` walks every midnight hour of the year against the real
`America/Chicago` zone and asserts two things: that the rules' day is **never
ahead** of the Central day, which is the property that lost the day, and that
the days it drifts on are **exactly** the list above. "About a week in March"
is the kind of claim that quietly becomes five months, which is how the flat
five survived.

An exact version needs the day of the week, and `timestamp.dayOfWeek()` exists
— so this is affordable later if those twenty-four March midnights ever matter.
It costs expressions in a function five clauses reach, which is why it was not
done as a drive-by on the night the rollover broke.

## the easter egg crown

`eggFirstFinder/state` records who found the easter egg first. Its *existence*
is the switch: the first claim made while it is absent is worth
**150,000,000** and creates it; every claim after is worth **25,000**.
(It was 25,000,000,000 until it was lowered on request — the machinery below was
built for that figure and none of it was loosened to match the smaller one.)

**Nobody writes it.** `allow write: if false`, with no shape check to fall
back on, because there is no shape worth checking — a client that can write
this document at all can name itself the first finder and leave everyone who
actually finds it on the small prize. `claimEasterEgg` sets it through the
Admin SDK, which bypasses rules, inside the same transaction that pays for it,
so there is no instant where the big prize has been paid and the next claimant
can still be paid it too. Two people finishing in the same second cannot both
win: Firestore aborts the loser, which retries and reads the winner's
document.

**Not even an admin may SET it**, which is the one place this file withholds a
power from them. Every other admin ability here is a write to a setting; this
is not a setting, it is the record of something that happened, and an admin
who could write it could hand a named account twenty-five billion by fiat with
no coin line anywhere to show it. They lose nothing: the grant button already
writes any number to any balance, and it logs.

### Clearing it is an admin's, and setting it is still nobody's

> "As an admin, I should be able to reset the main Easter egg prize to 25
> billion whenever."

`allow delete: if isAdminEmail()`, with `create` and `update` still `if false`.
This note previously said deleting would be *worse* than writing, on the
grounds that the next eighteen taps would be worth the big prize again. That
is what it does, and it is what was asked for — but the reasoning behind
"worse" was wrong, and the two halves are not the same act:

| | names a winner | moves coins | leaves a trace |
|---|---|---|---|
| **writing** the crown | yes, whoever you choose | 150,000,000 on their next claim | no coin line, no record of the grant |
| **deleting** it | no | none, by itself | the next claim's own coinLog line |

A delete puts the prize back on the table for **whoever earns it next**. That
claim still goes through `claimEasterEgg`, is still bounded once per account
by `eggFoundAt`, and still writes its own line under `easterEgg` — so the Coin
Tracker shows a second first-finder prize against whoever actually did the
taps. An admin can free the prize; they cannot decide who gets it. There is an
emulator case for exactly the two-step version of that (delete, then create
one naming yourself), because that is the shape that would undo the argument.

**It is not enough on its own, and the button says so.** `eggFoundAt` is still
per account, so clearing the crown only lets somebody who has *not already
claimed* win the big one — everybody else is refused by the once-ever bound
before the tier is even looked at. To hand it back to a particular person,
clear the crown and reset that player's egg on their row.

One consequence worth naming: an admin is exempt from the once-ever bound and
never takes the crown, so clear-and-run pays them 150,000,000 as often as
they like. That adds no power — the grant button writes any number to any
balance already — and every run of it lands in the coin log.

**An admin never takes the crown either**, and that is in the Cloud Function
rather than here: `planEggClaim()` takes an `admin` flag and refuses to set
`recordFirst` for one. The owner tests the egg by playing it, repeatedly —
that is what the repeat-claim exemption is for — and a test run that took the
crown would leave the first real player on 25,000 and a banner naming the
person who wrote the game.

Admins **read** it, for the line at the top of the hunters panel. Players
never do: their half of the same fact (who beat them to it) comes back in the
claim response, because a phone has no business knowing whether the big prize
is still on the table before it tries.

## selling an item back

> `isValidShopResell`, in `match /users/{uid}`.

"Make it so that you can sell items back to the shop for 50%."

The refund comes out of the **same price table a purchase is checked against**
(`priceTableFor`), so there is exactly one place a price lives and a re-priced
item cannot be bought at one number and sold at another. Every price in the
catalogue is even — asserted by a test, because the day one is not is the day
this rule starts refusing an honest sale and nothing on screen explains why —
so half is always a whole number.

**Tags are excluded and that is not tidiness.** A unique tag is 1-of-1 and its
ownership lives in a claim document that the tag-resell path releases on the
way out. Selling one through here would take the coins, drop the item and leave
the claim standing, so nobody could ever buy that tag again. Custom tags are
excluded for free: the text somebody typed is not in the catalogue, so it is
not in the price table.

**Nothing new can be minted here** — as long as the item was paid for. The
refund is half of a number the buyer already paid in full and the item is gone,
so a loop of buy-and-sell drains a balance rather than growing it.

### final sale

> `prices[sold] <= 1000000`. `SELL_BACK_MAX_PRICE` in `src/utils/economy/shop.js`
> is the client saying the same number; `deepEnd.test.js` reads it back out of
> the rule.

"As long as the item was paid for" is the whole of it, and there is a path
where it was not. **`isValidLootBoxOpen` does not price the item a box hands
over.** It cannot: naming the price means reading the ~199-entry catalogue map
inside the `users/{uid}` rules, which has already taken that path past
Firestore's 1000-expression ceiling once and broke every item grant in the
game. So it checks that exactly one new id was appended, that it is not half
the God set, and that a box price was paid — and any other item, for 2,000
coins, every three seconds, is accepted.

That is survivable while the dearest **sellable** item is the Millionaire pair
at 1,000,000: a forged open plus a sale nets 498,000. It stops being survivable
against the deep end. A 2,000-coin Common box granting `frame_infinity`, sold
back, is **+749,998,000 coins every three seconds** — a faucet 1,500 times the
size of the one that already exists, opened by a change that was only meant to
put expensive cosmetics on a shelf.

The bound is a **ceiling rather than a list of excluded ids**, because a list
is a thing somebody has to remember to add to and the next deep-end item would
be exploitable the day it shipped. 1,000,000 is exactly the dearest sellable
item in the catalogue, so nothing a player can sell today is affected.

The faucet that *remains* is the one that was already here: a forged open can
still grant any item under a million and sell it for half. Closing that needs
the loot clause to price what it grants, which is the expression-budget problem
above. It is named here so it is a known number rather than a surprise.

The matching client-side bound is **`LOOT_MAX_PRICE`** in `lootBox.js`: no box
draws from above 3,000,000 at all, because the lucky drop ignores the value
roll by design and would otherwise hand a billion-coin ring out of a 2,000-coin
box. That one is not a rule — it cannot be, for the same budget reason — so it
is a fairness bound on the honest client, and the final-sale ceiling is what
makes a dishonest one not worth running.


## smuggling items into a purchase

> `newInv.hasAll(oldInv)` in `isValidShopPurchase`.

**This clause was missing for the whole life of the shop, and all nine of its
sibling inventory clauses had it.** `isValidShopResell`, `isValidTagResell`,
`isValidCustomTagResell` and `isValidRetryUse` pin the set with
`oldInv.hasAll(newInv)`; `isValidLootBoxShape`, `isValidDarkMatterDrop`,
`isValidGodDrop`, `isValidMarketGrant` and `isValidMarketBuy` pin it with
`newInv.hasAll(oldInv)`. The purchase clause checked only that the array GREW
BY ONE and that the LAST entry was a real priced item that had been paid for.

It said nothing about the other entries. So a perfectly legal purchase could
rewrite the array on the way past:

```js
// holding ['cards_shark'], 100,000 coins. One write, and it is not forged -
// it is a 250-coin purchase of cards_turtle with a passenger.
await updateDoc(userRef, {
  coins: 99750,
  inventory: ['frame_millionaire', 'cards_turtle'],
});
```

No cooldown, no counter, no box price, no shape the client could not produce.
Then sell the passenger back for half. Against the emulator that minted
**4,973,750 coins in twenty writes** from a standing start, alternating
`cards_turtle` (250) and `cards_shark` (5,000) so `!(bought in oldInv)` kept
holding.

**Coins were not the worst payload.** The same write granted:

| smuggled | why it matters |
|---|---|
| `frame_eternal` + `banner_eternal` | the God set, which `shopItemPrices()` omits *precisely* so it can never be bought at any price |
| `tag_goat` | a 1-of-1 tag with **no claim doc in `shopTags`** — `equipSlotOk` asks only whether the id is in `inventory`, so two players could wear one name |
| `retry_daily_golf` | free retry tokens |
| `frame_infinity` | the 1,500,000,000 deep-end ring, for 250 coins |

The tag is the one that matters most on a family site. A name arriving on a
second player without the document that makes it unique is the same shape as
the room-chat forgery — the most player-harmful hole this app has had, and
again not a coin exploit.

**Why it was found now.** It is older than the deep end and the deep end did
not cause it (`git show` on the previous ruleset is byte-identical through
those lines). It surfaced because the deep end's own threat model — "a forged
loot open grants any id, so nothing dear may be sellable" — was handed to a
review pass, which replied that the forged loot open is not even necessary.
The final-sale ceiling is what kept the figure at ~500,000 a cycle rather than
750,000,000, so the cosmetics were safe on their own terms; they were just
sitting on top of this.

**Budget.** `users/{uid}` sits at Firestore's 1000-expression ceiling, so one
more clause is never free. Measured by padding `framePrices()` with dummy
entries: the shop branch has roughly **150 more price entries of headroom**
with this clause in place, and when it does break it breaks *inside the shop
branch* — the golf-tournament payout, the plain profile edit, the marketplace
collect and buy, and the animal-gear resell all still evaluate. That
containment is what the two-map `priceTableFor` split at the top of the file
was for.

## free boxes

> `isValidFreeBoxOpen`. Boxes won from a daily challenge or the login ladder.

Same shape as a paid open except that a COUNTER is spent instead of coins:
exactly one box leaves the stockpile, and coins may only go **up** — it is
free, but it can still refund a duplicate.

### the ceiling is per tier, and is that tier's price

Per tier rather than one raised number: a blanket 3,000,000 to make room for
Eternal would let a free **Uncommon** box pay three million, which throws away
the bound it was widened from.

Each figure is the tier's `price`, **not its `max`**. A free open moves coins
only when the roll lands on something already owned, and `duplicateRefund` is
`min(item.price, tier.price)` — the item itself arrives in `inventory`, not as
coins. The first draft used `max` (1,200,000 and 3,000,000) on the reasoning
that a box should pay what a box can pay, and that widened the faucet fivefold
for behaviour the game does not have. `lootBox.test.js` reads these out of the
catalogue and is what caught it.

### a tier missing from the list is a box nobody can open

`spent` counts zero and the write is refused. That is what adding the Mythic
and Eternal ladders would have done without touching this clause.

It is also how **`loot_sovereign` is kept paid-only**, and that is deliberate
rather than an oversight. A Sovereign duplicate refunds up to 25,000,000,
which is a hundred times the largest ceiling in this clause; and a box that
pays a 1,500,000,000 cosmetic should not arrive from a daily challenge. If one
is ever given away, this clause needs its own entry and its own ceiling, and
the client needs a path that grants it — today neither exists, in both halves.
