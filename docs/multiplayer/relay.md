# The relay

The relay is the real-time half of the online game: a Cloudflare Worker named `daggerfall-online` with one Durable
Object class, `Room`. This page covers its entry point, its room kinds, the `Room` object, storage and alarms, and how
to deploy and test it. Scaling, the chat hub and cost are in [relay-scaling-and-cost.md](relay-scaling-and-cost.md).

## Where it lives

| Path                         | What it holds                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/wrangler.toml`       | Worker config: `ROOMS` binding to class `Room` (SQLite-backed), `METRICS` Analytics Engine dataset `daggerfall_relay`, `ACCOUNTS` service binding to `daggerfall-accounts`, `[vars]` |
| `server/src/index.js`        | The Worker `fetch` handler and the `Room` class (about 9,800 lines)                                                                                                                  |
| `server/src/relay.js`        | One line: `export * from '../../src/net/wire.js'`. The relay's protocol rules are the client's own module                                                                            |
| `server/src/relayFacts.ts`   | The answers to `/health` and `/profile`, and `relayProfileHash`, the hash (`ph`) of the profile the relay plays by                                                                   |
| `server/src/helloDoor.ts`    | `helloDoorRefused`: the doors a hello must pass (profile hash, then the hello law numbers)                                                                                           |
| `server/src/helloGate.js`    | `preTokenGate`, `placeGate`: each room's bucket of hellos a second, spent before or after the token                                                                                  |
| `server/src/relayScale.js`   | Scale constants, `askRoom`, `layerWalk`, `RoomMetrics`, `roomKindOf`, `ROOM_CALL_MS`                                                                                                 |
| `server/src/cell*.js`        | Cell tree: `cellNodes.js` (Worker door), `cellMoves.js` (directory), `cellHandover.js` (row moves)                                                                                   |
| `server/src/foesHold.js`     | Holds oversized first `foes` frames and releases them one sender at a time                                                                                                           |
| `server/src/drainWindows.js` | `flushAtDrain(room)`: posts open feed windows and clears timers when the last socket leaves                                                                                          |
| `server/src/sdCopy.js`       | Super Dungeon copy rooms and per-account Super Dungeon state on the hub                                                                                                              |
| `server/src/staff*.js`       | Staff features on the relay; see [staff-tools.md](staff-tools.md)                                                                                                                    |

The relay imports a large part of `src/net/` (wire rules, receipts, boss brains, arena law). Wrangler
bundles those relative imports. A change to any file in that import graph is a relay change; see
[wire-protocol.md](wire-protocol.md).

## The Worker entry

`export default { fetch }` in `server/src/index.js` matches in this order:

| Path                        | Handler                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `/health`                   | JSON `{ ok, service: 'daggerfall-online', version: RELAY_VERSION, ph, t }`              |
| `/profile`                  | JSON `{ v: RELAY_VERSION, ph, profile }`: the server profile the relay plays by (below) |
| `SD_OPEN_PATH`              | `sdOpenDoor` (Super Dungeon open check)                                                 |
| `/v1/law` (`SAFE_LAW_PATH`) | `lawDoor`: signed orders from the account service (bans, mutes, staff orders)           |
| `/room/<key>`               | A WebSocket to the Room named `<key>`                                                   |

`relayFactsAnswer` (`server/src/relayFacts.ts`) answers both fact paths. Every answer allows any origin, because the
game page is served from another host than the relay.

`roomOf` (`src/net/wire.js`) accepts only `/room/<key>` with a key of `[A-Za-z0-9_.,:+-]{1,80}`. Before any object is
created, the Worker refuses unknown or closed keys with 404 (`isChatRoom`, `isGateRoom`/`gateHolds`, `isSdRoom` plus
`sdLiveAsk`, `isEgRoom`, `isArenaRoom`, private-interior and coarse cell-node checks). A request without
`Upgrade: websocket` gets 426.

Dispatch after the guards:

- `isCellRoom(key)`: `cellDoor` resolves the cell to the node that holds it.
- `isLayered(key)` or `isGateRoom(key)`: `layerWalk` picks a layer (`<key>#<ly>`, up to `LAYERS_MAX` layers).
- Otherwise: `askRoom(env.ROOMS, key, request)`, which uses `ROOMS.idFromName`.

## Room kinds

Clients build keys; the Worker only validates them. Key builders live in `src/net/`.

| Kind                   | Key shape                                                                                 | Builder                                          |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Exterior cell          | `world:<x>,<y>` (16 map pixels a side)                                                    | `worldRoom` in `wire.js`; halo via `cellHaloFor` |
| Cell node (split area) | `cell:<level>:<x>,<y>`                                                                    | `src/net/cellTree.js` (never a client room)      |
| Dungeon / interior     | `dungeon:m<id>...`, `interior:m<id>.<n>`                                                  | `roomKeyFor` in `src/net/online.js`              |
| Private instance       | `dungeon:m<id>.i<owner16hex>.<epoch8hex>`                                                 | `instanceRoomOf` in `src/net/instanceRoom.js`    |
| Owned interior / boat  | `owned:...`                                                                               | `src/net/privateInterior.js`                     |
| Chat hub and channels  | `chat:world`, `chat:region.<n>`, `chat:lang.<code>`, `chat:trade`, `chat:lfg`, shard keys | `wire.js`, `src/net/hubShards.js`                |
| Gate courts            | `gate:<day>[.<court>]`, copies `#<k>`                                                     | `src/net/gate/gateLaw.js`                        |
| Siege / royal          | `siege:<seat>:<week>`, `royal:<seat>:<week>`                                              | `src/net/siege/siegeRef.js`                      |
| Arena                  | `arena:hall`, `arena:b<16hex>`, `arena:p<code>`, `arena:x<hour>`                          | `src/net/arena/arenaLaw.js`                      |
| Super Dungeon          | `sd:<slot>.<owner>`                                                                       | `src/net/superDungeon/sdLaw.js`                  |
| Park registry          | `parkreg:<owner>`                                                                         | `parkRegistryRoom` in `wire.js`                  |

`chat:world` is also the **hub**: the object that holds cross-room state (parties, guild outboxes, relay settings,
event records, receipts).

## The Room object

- **Hibernation API.** `Room.fetch` creates a `WebSocketPair`, checks the seat cap (`SOCKETS_MAX`, or
  `CHAT_SOCKETS_MAX` for chat rooms) and calls `state.acceptWebSocket`. The runtime calls `webSocketMessage`,
  `webSocketClose` and `webSocketError`. The object finds its sockets with `state.getWebSockets()`.
- **Per-socket state** is the socket attachment (`_attach(ws)`): room key, peer id, account, subject, layer, hidden
  flag, shard id. The runtime limits an attachment to 2 KiB. In-memory indexes (`_idx`, `_vidIdx`, `_looks`) are
  rebuilt after a wake.
- **Message dispatch.** `webSocketMessage` calls `_message(ws, message)`, then `_reap()` and `_metricsTick()`.
  `_message` is not a `switch`. It runs pre-parse fast paths (frames recognised by prefix: `WORLD_PREFIX`,
  `FOES_PREFIX`, `OWN_PREFIX`, `QUEST_PREFIX`), then parses JSON and tests `m.t` in a chain. New behaviour goes into
  a method of its own, called from that chain.
- **Sending.** `_send(ws, text)` offers each frame to the bulk outbox (`server/src/bulk-outbox.ts`) first. A frame
  of a bulk type in the channel table (`src/net/channel-table.ts`: `world`, `quest`) longer than 16 KiB waits in
  its socket's queue and goes out as piece frames, one a socket every `BULK_TICK_MS` (50 ms) and at most
  `BULK_ROOM_PIECES_PER_TICK` (10) a room. Every other frame goes at once through `_sendNow`, which first flushes the
  pose batch the socket is owed, so poses arrive between the pieces. A virtual shard socket is never pieced: its shard
  pieces the frame to the real socket. A change of host drops queued world frames from the old host and marks those
  sockets as not yet handed a memory.
- **Rate limits.** Every frame kind has a token bucket from `wire.js` (`poseGate`, `chatGate`, `foesGate`, `actGate`,
  and so on). A sender that overspends gets strikes (`DROP_STRIKES_MAX`, `CHAT_STRIKES_MAX`) and is closed with
  `CLOSE_POLICY` (1008).

### The hello

The first frame is `{ t: 'hello', id, secret, name, look, pose, tok, ph, ... }`. Nothing is written for a hello until
it has passed every check below, in this order:

1. The room's hello gate (`preTokenGate`, `server/src/helloGate.js`) spends the room's bucket of hellos. Battle,
   arena floor, Super Dungeon, instance, cell and world rooms spend it after the token instead (`placeGate`). A cell
   or world room's hello that carries a pass from the door (`dp`, below) spends the pass instead of the room's bucket.
   A busy refusal names its wait in the close reason: `busy, wait <s>`, or `busy, token unread, wait <s>`, with `s`
   from 1 to 30 seconds: the refused still ahead at the room's hello rate.
2. The hello doors (`helloDoorRefused`, `server/src/helloDoor.ts`). The first door compares the hello's `ph` with the
   relay's own profile hash and refuses another one with the reason `other rules`. The next doors check the law
   numbers (`GROUND_LAW`, `GRANT_HELLO_LAW`, `LOOT_HELLO_LAW`, the lease door, the cell-tree `of` field) and refuse an
   older build with a reason such as `old ground` or `old cells`. Each refusal sends an `error` frame with the
   player's words, then closes with `CLOSE_POLICY`.
3. `_named` checks the identity token. It needs `IDENTITY_PUBLIC_KEY` (a `[vars]` entry; a public key is not a
   secret): if the key is missing or does not import, every hello is refused, so the relay fails closed.
   `verifyToken` (`src/net/identityToken.js`) checks the Ed25519 token. The TTL ceiling is
   `min(IDENTITY_MAX_TTL_S, MAX_TTL_S)`, 300 s.
4. Ban, hidden-staff and freeze checks run (`_bannedHello`, `hiddenHello`, `frozenHello`), then the gate for rooms
   that spend it after the token.
5. The room answers `{ t: 'welcome', id, peers, host, world, now, v, ph }`. `v` is `RELAY_VERSION` and `ph` is the
   profile hash. A stored memory longer than one piece leaves the welcome of a joiner that is not the host
   (`"world":null,"wf":1`) and follows it through the bulk outbox as `{ t: 'world', wf: 1, id, data }`.

The hello carries no relay version. The client compares `v` and `ph` from the welcome with its own and refuses a relay
on another version or other rules (see [wire-protocol.md](wire-protocol.md), One version, client and relay).

### The server profile

The relay plays by one server profile: the data that holds the server's online rules (decisions 58 and 65). Today it
is `OFFICIAL_PROFILE` (`src/net/profile/officialProfile.ts`), bundled into the relay at build time. `relayFacts.ts`
computes its hash once (`relayProfileHash`, SHA-256 of the profile's canonical JSON, `src/net/profile/profileHash.ts`)
and names it as `ph` in `/health`, `/profile` and every welcome. An online page fetches `/profile` before its world
boots ([boot-and-frame.md](../architecture/boot-and-frame.md), The profile door) and sends the same `ph` in every
hello.

Because the profile is in the relay bundle, an edit to `officialProfile.ts` is a relay change and needs a new
`RELAY_VERSION` ([wire-protocol.md](wire-protocol.md)). The self-host kit has no setting for another profile yet: a
server on other rules needs a build with another profile. Decision 122 (3) moves the profile into a file the kit
loads; that is not built yet.

## Durable storage

Each Room has its own SQLite-backed storage (`state.storage`). Main keys:

| Key                                                         | Meaning                                                          |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `hub`                                                       | Marks the hub object; `alarm()` branches on it                   |
| `relaycfg`                                                  | Relay settings set in game with `/relay` (`src/net/relayCfg.js`) |
| `WORLD_META`, `worldChunkKey(i)`                            | The stored world snapshot of a room (published by a client host) |
| `BANS_KEY`, `EVENT_KEY`, `HOME_WORDS_KEY`, `GUILD_OUTS_KEY` | Bans, live event, home notes, guild outbox                       |
| `look:`, `acct:`, `party:`, `park:`                         | Per-peer looks, accounts, parties, parked caravans               |
| `*_RC_PREFIX` (`raid`, `sd`, `egrc:`, `star`, ...)          | Reward receipts held for claim                                   |
| `sweep:<kind>`                                              | Cursors for the paged sweeps in `_sweepHub`                      |
| `reg`                                                       | Park registry record                                             |

The cell tree moves stored rows between nodes when it splits or merges. `cellHandover.js` classifies every key
(`KEY_CLASSES`: part, copy, drop, block). An unknown key class blocks the move, so a **new storage key needs a class
in `cellHandover.js`**.

## Alarms

One alarm per object. `alarm()` runs, in order: the cell directory plan (`cellPlanAlarm`), the bus silence sweep, the
shard's hub flush and poll (`_hubUpFlush`, `_hubPollEnsure`), sea work, then:

- on the hub: `_sweepHub` (paged sweep of expired accounts, parties, looks, receipts) and the Abyss Dungeon
  director's beat (`_sdBeat`);
- elsewhere: park-registry and caravan-decor expiry, and the per-mode ticks (`_gateTick`, `_siegeTick`, `_arenaTick`,
  `_serpentTick`), then `_reap`.

Every `setAlarm` re-arms the object. See [relay-scaling-and-cost.md](relay-scaling-and-cost.md) for what that costs.

## Configuration

`server/wrangler.toml` `[vars]`:

| Var                                                                                             | Use                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `IDENTITY_PUBLIC_KEY`, `IDENTITY_MAX_TTL_S`                                                     | Identity token check                       |
| `DOOR_ROOM_RATE`, `DOOR_SERVER_RATE`                                                            | The door's pace; see The door              |
| `CELL_SPLIT_AT`, `CELL_SPLIT_DWELL_MS`, `CELL_MERGE_AT`, `CELL_MERGE_DWELL_MS`, `REGION_SHARDS` | Scaling; see the scaling page              |
| `MOD_FEED_URL`, `GRANT_FEED_URL`, `HIDDEN_SEEN_URL`, `STAFF_NET_FEED_URL`, `REACTION_FEED_URL`  | Signed feeds posted to the account service |
| `RAID_TOWNS_SHA256`, `BOSS_BODY`                                                                | Raid town list check; boss body mode       |

Secrets (set by the account deploy, never in the file): `GATE_SIGNING_KEY` (signs receipts, chat stamps, room
leases, feeds).

## Deploy

`.github/workflows/relay-deploy.yml` runs on every push to `main` and on manual dispatch.

1. Job `drift` reads `RELAY_VERSION` from `src/net/wire.js` and the live `/health` version. It deploys only when they
   differ (or on dispatch with `redeploy`, for a `wrangler.toml`-only change).
2. Job `verify` runs `verify.yml`.
3. Job `deploy` checks that `IDENTITY_PUBLIC_KEY` matches the account service's `/v1/pubkey`, waits for live sieges
   (`/v1/seats/sieges/live`), then runs `wrangler deploy` from `server/`. Dispatch with `force` skips the wait.
4. It polls `/health` until the new version answers; a miss fails the run.

**A deploy restarts every Durable Object and closes every socket.** All players drop and reconnect.
The relay's door paces them back (below); `src/net/reconnectWave.js` spreads the sockets the door does not pace. The
account service deploys separately and drops nobody.

### The door

`server/src/relay-door.ts` paces a place's players back after a restart, and shows each player its place in line.

- A page asks `GET /door?room=<key>&id=<page id>` before it opens its first socket into a cell or a world room, and
  again after a drop. A session that is already in and only changes rooms does not ask.
- The answer is 200 `{ pass, until }`, or 503 `{ error: 'queue', position, wait }` with `retry-after`: the account
  service's sign-in line answers in the same shape. Any other answer lets the page in without a pass.
- Each room's line lets `DOOR_ROOM_RATE` in a second (default 4: a room of 200 returns in about 50 s), under one
  server-wide line of `DOOR_SERVER_RATE` (default 4: the 200-player server in about 50 s). Both are Worker vars a
  server owner may set. The account service's `ADMIT_RATE` must stay at or above `DOOR_SERVER_RATE`, or it forms a
  second, slower line.
- A pass lasts `DOOR_PASS_MS` (15 s) and opens one hello into its own room. The hello carries it as `dp`; the room
  spends it at the door object, and a pass it cannot spend within `DOOR_SPEND_WAIT_MS` (1 s) leaves the hello to the
  room's bucket.
- A waiting page holds no socket, seat or attachment on the relay, only its place in the door's memory. A line holds
  at most `DOOR_ROOM_PLACES_MAX` places, the server-wide line `DOOR_SERVER_PLACES_MAX`, and the door
  `DOOR_LINES_MAX` lines; past a bound a page goes in without a pass.
- The lines live in memory in one Room object named `#door`, which no socket can reach. A restart loses them, and
  every page asks again. The door fails open: no answer within `DOOR_ASK_WAIT_MS` (2 s) lets the page in.
- Within one room the order is first come, first served. When the server-wide line holds a page that its room would
  let in, its place among the others its room let in is by the time of its next ask.

## Running and testing

- Unit tests run the relay in Node with a fake Durable Object: `test/fakeRoom.mjs` (`fakeRoom`, `fakeRooms`,
  `roomSigner`) gives storage, alarms, 2 KiB attachments and `wake()` (a fresh `Room` over the same state, as after
  hibernation). It mints real Ed25519 tokens. `test/fakeSocket.mjs` is the socket.
- Relay tests are in `test/server/` and `test/net/` (for example `online_relay.test.js`, `cellmoves.test.js`,
  `cellhandover.test.js`, `relaydeploy.test.js`). Set `HUB_POLL=driven` to stop the hub poll loop; the test then calls
  `_hubPoll` itself.
- `npm run load` (`tools/loadHarness.mjs`) runs a bot fleet against the real relay and account service in local
  workerd (`--bots`, `--minutes`, `--scenario storm` restarts the relay half way, `--selfhost` serves both from the
  self-host kit). `tools/lib/wranglerLaunch.mjs` starts wrangler.
- `cd server && npx wrangler dev` runs the Worker locally. Point the client at it with `?server=ws://localhost:<port>`.

## Traps

- `server/src/index.js` is the entrypoint, so every named export is read as an entrypoint by the runtime. Put shared
  constants in `relayScale.js` or `src/net/`, not as exports of `index.js`.
- New behaviour goes into a module the Room calls, not into `_message` or `fetch` directly.
- The runtime calls no `webSocketClose` for a close the object made itself. Code that closes a socket must do the
  leave work itself (see `_dead`).
- Calls to other rooms carry `ROOM_CALL_MS` (5 s) deadlines. A Room that waits on another Room without one can hang.
