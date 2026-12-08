// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, euint32, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title HushDice — Liar's Dice where nobody ever sees your hand
/// @notice Every die is rolled with onchain FHE randomness and stays encrypted forever.
///         Each player can decrypt only their own dice. When someone calls "Liar!", the contract
///         counts matching dice under encryption and publicly decrypts ONLY the total — the
///         individual hands are never revealed, not even after the game ends.
/// @dev Rules: faces 1..6, ones are wild, bids are on faces 2..6. A bid must raise the quantity,
///      or keep it and raise the face. On a challenge, if count >= bid quantity the challenger
///      loses a die, otherwise the bidder does. Last player holding dice wins.
///
///      House bots ("blind bots") play with dice that nobody can decrypt — not even the deployer.
///      Their call/raise decision is computed under FHE from their own encrypted dice plus an
///      encrypted coin flip, and only the decision itself is decrypted.
///
///      Internally dice are stored as face indices 0..5 (face = index + 1).
contract HushDice is ZamaEthereumConfig {
    // ───────────────────────────────────────────── constants
    uint8 public constant MAX_SEATS = 4;
    uint8 public constant START_DICE = 5;
    uint64 public constant TURN_TIMEOUT = 10 minutes;

    // ───────────────────────────────────────────── types
    enum Phase {
        None,
        Lobby,
        Bidding,
        Revealing, // a "Liar!" call is waiting for its public decryption
        BotThinking, // a blind bot's decision is waiting for its public decryption
        Finished
    }

    struct Table {
        address host;
        Phase phase;
        uint8 seatCount;
        uint8 turn; // seat whose turn it is
        uint8 bidQty; // 0 = no bid yet this round
        uint8 bidFace; // 2..6
        uint8 bidder; // seat that placed the current bid
        uint8 challenger; // seat that called liar
        uint8 winner; // valid when phase == Finished
        uint32 round;
        uint64 turnDeadline; // only enforced on human turns
        bytes32 pending; // handle awaiting public decryption
    }

    struct Seat {
        address player; // address(0) for a blind bot
        bool bot;
        uint8 dice;
    }

    // ───────────────────────────────────────────── storage
    uint256 public tableCount;
    mapping(uint256 tableId => Table table) private _tables;
    mapping(uint256 tableId => Seat[MAX_SEATS] seats) private _seats;
    mapping(uint256 tableId => euint8[START_DICE][MAX_SEATS] hands) private _dice;

    // ───────────────────────────────────────────── events
    event TableCreated(uint256 indexed id, address indexed host);
    event SeatTaken(uint256 indexed id, uint8 seat, address player, bool bot);
    event RoundStarted(uint256 indexed id, uint32 round, uint8 starter, uint8 totalDice);
    event BidPlaced(uint256 indexed id, uint32 round, uint8 seat, uint8 qty, uint8 face);
    event LiarCalled(uint256 indexed id, uint32 round, uint8 challenger, bytes32 countHandle);
    event BotThinking(uint256 indexed id, uint32 round, uint8 seat, bytes32 decisionHandle);
    event ChallengeResolved(
        uint256 indexed id,
        uint32 round,
        uint8 challenger,
        uint8 bidder,
        uint8 qty,
        uint8 face,
        uint8 count,
        uint8 loser
    );
    event TimedOut(uint256 indexed id, uint32 round, uint8 seat);
    event Eliminated(uint256 indexed id, uint8 seat);
    event GameFinished(uint256 indexed id, uint8 winner, address player);

    // ───────────────────────────────────────────── errors
    error WrongPhase();
    error NotYourTurn();
    error NotHost();
    error TableFull();
    error AlreadySeated();
    error NotEnoughPlayers();
    error InvalidBid();
    error NoBidToChallenge();
    error TooEarly();

    // ═════════════════════════════════════════════ lobby

    /// @notice Create a table. You take seat 0. `bots` blind bots join immediately.
    /// @param bots number of blind bots (0..3)
    /// @param startNow start the first round right away (solo play: `createTable(2, true)`)
    function createTable(uint8 bots, bool startNow) external returns (uint256 id) {
        if (bots >= MAX_SEATS) revert TableFull();
        id = ++tableCount;
        Table storage t = _tables[id];
        t.host = msg.sender;
        t.phase = Phase.Lobby;
        emit TableCreated(id, msg.sender);

        _seat(id, msg.sender, false);
        for (uint8 i = 0; i < bots; ++i) _seat(id, address(0), true);

        if (startNow) _start(id);
    }

    function join(uint256 id) external {
        Table storage t = _tables[id];
        if (t.phase != Phase.Lobby) revert WrongPhase();
        Seat[MAX_SEATS] storage s = _seats[id];
        for (uint8 i = 0; i < t.seatCount; ++i) {
            if (s[i].player == msg.sender) revert AlreadySeated();
        }
        _seat(id, msg.sender, false);
    }

    function addBot(uint256 id) external {
        Table storage t = _tables[id];
        if (msg.sender != t.host) revert NotHost();
        if (t.phase != Phase.Lobby) revert WrongPhase();
        _seat(id, address(0), true);
    }

    function start(uint256 id) external {
        Table storage t = _tables[id];
        if (msg.sender != t.host) revert NotHost();
        if (t.phase != Phase.Lobby) revert WrongPhase();
        _start(id);
    }

    // ═════════════════════════════════════════════ play

    /// @notice Bid that at least `qty` dice on the table show `face` (ones are wild).
    function bid(uint256 id, uint8 qty, uint8 face) external {
        Table storage t = _tables[id];
        _requireHumanTurn(t, id);
        _validateBid(t, id, qty, face);
        _placeBid(t, id, t.turn, qty, face);
        _advance(id);
    }

    /// @notice Call the current bid a lie. Starts the encrypted count.
    function callLiar(uint256 id) external {
        Table storage t = _tables[id];
        _requireHumanTurn(t, id);
        if (t.bidQty == 0) revert NoBidToChallenge();
        _openChallenge(t, id, t.turn);
    }

    /// @notice Submit the KMS-signed public decryption of a challenge count. Callable by anyone.
    function resolveChallenge(uint256 id, uint8 count, bytes calldata decryptionProof) external {
        Table storage t = _tables[id];
        if (t.phase != Phase.Revealing) revert WrongPhase();
        _verify(t.pending, count, decryptionProof);
        _settle(t, id, t.challenger, count);
    }

    /// @notice Submit the KMS-signed public decryption of a blind bot's decision. Callable by anyone.
    /// @param result 0 = the bot raises; k > 0 = the bot calls liar and the table count is k - 1
    function resolveBot(uint256 id, uint8 result, bytes calldata decryptionProof) external {
        Table storage t = _tables[id];
        if (t.phase != Phase.BotThinking) revert WrongPhase();
        _verify(t.pending, result, decryptionProof);
        t.pending = bytes32(0);

        if (result == 0) {
            t.phase = Phase.Bidding;
            _placeBid(t, id, t.turn, t.bidQty + 1, t.bidFace);
            _advance(id);
        } else {
            _settle(t, id, t.turn, result - 1);
        }
    }

    /// @notice If a human sits on their turn past the deadline, anyone can make them lose a die.
    function claimTimeout(uint256 id) external {
        Table storage t = _tables[id];
        if (t.phase != Phase.Bidding) revert WrongPhase();
        if (_seats[id][t.turn].bot) revert WrongPhase();
        if (block.timestamp <= t.turnDeadline) revert TooEarly();
        emit TimedOut(id, t.round, t.turn);
        _loseDie(t, id, t.turn);
    }

    // ═════════════════════════════════════════════ views

    function getTable(uint256 id) external view returns (Table memory) {
        return _tables[id];
    }

    function getSeats(uint256 id) external view returns (Seat[] memory seats) {
        uint8 n = _tables[id].seatCount;
        seats = new Seat[](n);
        for (uint8 i = 0; i < n; ++i) seats[i] = _seats[id][i];
    }

    /// @notice Encrypted handles of a seat's live dice. Only that seat's player can decrypt them.
    function getDice(uint256 id, uint8 seat) external view returns (euint8[] memory hand) {
        uint8 n = _seats[id][seat].dice;
        hand = new euint8[](n);
        for (uint8 i = 0; i < n; ++i) hand[i] = _dice[id][seat][i];
    }

    function totalDice(uint256 id) public view returns (uint8 total) {
        uint8 n = _tables[id].seatCount;
        for (uint8 i = 0; i < n; ++i) total += _seats[id][i].dice;
    }

    // ═════════════════════════════════════════════ internals: flow

    function _seat(uint256 id, address player, bool bot) private {
        Table storage t = _tables[id];
        if (t.seatCount >= MAX_SEATS) revert TableFull();
        uint8 i = t.seatCount;
        t.seatCount = i + 1;
        _seats[id][i] = Seat({player: player, bot: bot, dice: START_DICE});
        emit SeatTaken(id, i, player, bot);
    }

    function _start(uint256 id) private {
        if (_tables[id].seatCount < 2) revert NotEnoughPlayers();
        _startRound(id, 0);
    }

    function _startRound(uint256 id, uint8 starter) private {
        Table storage t = _tables[id];
        ++t.round;
        t.bidQty = 0;
        t.bidFace = 0;
        t.pending = bytes32(0);
        t.phase = Phase.Bidding;
        t.turn = starter;

        uint8 n = t.seatCount;
        for (uint8 s = 0; s < n; ++s) {
            Seat storage seat = _seats[id][s];
            for (uint8 d = 0; d < seat.dice; ++d) {
                euint8 die = _rollDie();
                FHE.allowThis(die);
                if (!seat.bot) FHE.allow(die, seat.player);
                _dice[id][s][d] = die;
            }
        }
        emit RoundStarted(id, t.round, starter, totalDice(id));
        _beginTurn(id);
    }

    /// @dev Move to the next live seat and start its turn.
    function _advance(uint256 id) private {
        Table storage t = _tables[id];
        t.turn = _nextAlive(id, t.turn);
        _beginTurn(id);
    }

    /// @dev Humans get a deadline. Blind bots act immediately when the outcome is forced or
    ///      obvious, otherwise they start an encrypted decision and wait for its decryption.
    function _beginTurn(uint256 id) private {
        Table storage t = _tables[id];
        while (true) {
            uint8 seatIdx = t.turn;
            if (!_seats[id][seatIdx].bot) {
                t.turnDeadline = uint64(block.timestamp) + TURN_TIMEOUT;
                return;
            }
            uint8 total = totalDice(id);

            // Bot opens the round: a modest public bid (it reveals nothing about its dice).
            if (t.bidQty == 0) {
                uint8 qty = total / 4 == 0 ? 1 : total / 4;
                uint8 face = 2 + uint8(t.round % 5);
                _placeBid(t, id, seatIdx, qty, face);
                t.turn = _nextAlive(id, seatIdx);
                continue;
            }
            // Bid already claims every die on the table: the only move is to call.
            if (t.bidQty >= total) {
                _openChallenge(t, id, seatIdx);
                return;
            }
            uint8 mine = _seats[id][seatIdx].dice;
            uint8 expectedOthers = (total - mine) / 3; // P(match) = 1/3 with ones wild
            // The other dice alone should cover the bid: raising needs no secret, skip the FHE round-trip.
            if (t.bidQty <= expectedOthers) {
                _placeBid(t, id, seatIdx, t.bidQty + 1, t.bidFace);
                t.turn = _nextAlive(id, seatIdx);
                continue;
            }
            _botDecide(t, id, seatIdx, t.bidQty - expectedOthers);
            return;
        }
    }

    /// @dev Encrypted decision: call if (myMatches + coin) < need, where coin ∈ {0,1} is an
    ///      encrypted bluff. The output also carries the full table count so a call settles in
    ///      the same decryption round-trip: 0 = raise, k = call with count k - 1.
    function _botDecide(Table storage t, uint256 id, uint8 seatIdx, uint8 need) private {
        euint8 mine = _countMatches(id, t.bidFace, seatIdx, true);
        euint8 confidence = FHE.add(mine, FHE.randEuint8(2));
        ebool callIt = FHE.lt(confidence, need);
        euint8 everyone = _countMatches(id, t.bidFace, 0, false);
        euint8 result = FHE.select(callIt, FHE.add(everyone, 1), FHE.asEuint8(0));

        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
        t.pending = FHE.toBytes32(result);
        t.phase = Phase.BotThinking;
        emit BotThinking(id, t.round, seatIdx, t.pending);
    }

    function _openChallenge(Table storage t, uint256 id, uint8 challenger) private {
        euint8 count = _countMatches(id, t.bidFace, 0, false);
        FHE.allowThis(count);
        FHE.makePubliclyDecryptable(count);
        t.pending = FHE.toBytes32(count);
        t.challenger = challenger;
        t.phase = Phase.Revealing;
        emit LiarCalled(id, t.round, challenger, t.pending);
    }

    function _settle(Table storage t, uint256 id, uint8 challenger, uint8 count) private {
        uint8 loser = count >= t.bidQty ? challenger : t.bidder;
        emit ChallengeResolved(id, t.round, challenger, t.bidder, t.bidQty, t.bidFace, count, loser);
        t.pending = bytes32(0);
        _loseDie(t, id, loser);
    }

    function _loseDie(Table storage t, uint256 id, uint8 loser) private {
        Seat storage s = _seats[id][loser];
        --s.dice;
        if (s.dice == 0) emit Eliminated(id, loser);

        uint8 alive;
        uint8 last;
        for (uint8 i = 0; i < t.seatCount; ++i) {
            if (_seats[id][i].dice > 0) {
                ++alive;
                last = i;
            }
        }
        if (alive == 1) {
            t.phase = Phase.Finished;
            t.winner = last;
            t.pending = bytes32(0);
            emit GameFinished(id, last, _seats[id][last].player);
            return;
        }
        // Loser opens the next round; if they're out, the next live seat does.
        uint8 starter = s.dice > 0 ? loser : _nextAlive(id, loser);
        _startRound(id, starter);
    }

    function _placeBid(Table storage t, uint256 id, uint8 seatIdx, uint8 qty, uint8 face) private {
        t.bidQty = qty;
        t.bidFace = face;
        t.bidder = seatIdx;
        emit BidPlaced(id, t.round, seatIdx, qty, face);
    }

    // ═════════════════════════════════════════════ internals: encrypted math

    /// @dev Uniform face index in 0..5 from a 16-bit encrypted random value:
    ///      floor(r * 6 / 2^16). Each face gets 10922 or 10923 of the 65536 outcomes
    ///      (max bias ≈ 0.009%). Multiply-shift avoids a costly encrypted remainder.
    function _rollDie() private returns (euint8) {
        euint32 r = FHE.asEuint32(FHE.randEuint16());
        return FHE.asEuint8(FHE.shr(FHE.mul(r, 6), 16));
    }

    /// @dev Count dice showing `face` or 1 (wild). With `onlyOne`, counts just `seatIdx`'s dice.
    ///      Uses a pairwise tree sum to keep the sequential FHE depth logarithmic.
    function _countMatches(uint256 id, uint8 face, uint8 seatIdx, bool onlyOne) private returns (euint8) {
        uint8 from = onlyOne ? seatIdx : 0;
        uint8 to = onlyOne ? seatIdx + 1 : _tables[id].seatCount;

        uint256 n;
        for (uint8 s = from; s < to; ++s) n += _seats[id][s].dice;
        euint8[] memory terms = new euint8[](n);

        uint256 k;
        for (uint8 s = from; s < to; ++s) k = _collectHits(id, s, face - 1, terms, k);
        return _treeSum(terms, n);
    }

    /// @dev Append one encrypted 0/1 per live die of `seatIdx`: 1 if it shows `faceIdx` or a wild one.
    function _collectHits(
        uint256 id,
        uint8 seatIdx,
        uint8 faceIdx,
        euint8[] memory terms,
        uint256 k
    ) private returns (uint256) {
        uint8 dice = _seats[id][seatIdx].dice;
        euint8[START_DICE] storage hand = _dice[id][seatIdx];
        for (uint8 d = 0; d < dice; ++d) {
            ebool hit = FHE.or(FHE.eq(hand[d], faceIdx), FHE.eq(hand[d], uint8(0)));
            terms[k] = FHE.asEuint8(hit);
            ++k;
        }
        return k;
    }

    function _treeSum(euint8[] memory terms, uint256 n) private returns (euint8) {
        while (n > 1) {
            uint256 half = (n + 1) / 2;
            for (uint256 i = 0; i < n / 2; ++i) {
                terms[i] = FHE.add(terms[2 * i], terms[2 * i + 1]);
            }
            if (n % 2 == 1) terms[half - 1] = terms[n - 1];
            n = half;
        }
        return terms[0];
    }

    function _verify(bytes32 handle, uint8 clear, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, abi.encode(clear), proof);
    }

    // ═════════════════════════════════════════════ internals: helpers

    function _requireHumanTurn(Table storage t, uint256 id) private view {
        if (t.phase != Phase.Bidding) revert WrongPhase();
        Seat storage s = _seats[id][t.turn];
        if (s.bot || s.player != msg.sender) revert NotYourTurn();
    }

    function _validateBid(Table storage t, uint256 id, uint8 qty, uint8 face) private view {
        if (face < 2 || face > 6) revert InvalidBid();
        if (qty == 0 || qty > totalDice(id)) revert InvalidBid();
        if (t.bidQty != 0) {
            bool higher = qty > t.bidQty || (qty == t.bidQty && face > t.bidFace);
            if (!higher) revert InvalidBid();
        }
    }

    function _nextAlive(uint256 id, uint8 from) private view returns (uint8) {
        uint8 n = _tables[id].seatCount;
        for (uint8 step = 1; step <= n; ++step) {
            uint8 i = uint8((from + step) % n);
            if (_seats[id][i].dice > 0) return i;
        }
        return from;
    }
}
