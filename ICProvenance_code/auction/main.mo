import Map "mo:core/Map";
import Nat "mo:core/Nat";
import Int "mo:core/Int";
import Text "mo:core/Text";
import Principal "mo:core/Principal";
import Time "mo:core/Time";
import Timer "mo:core/Timer";
import Random "mo:core/Random";
import Array "mo:core/Array";
import Iter "mo:core/Iter";
import Error "mo:core/Error";
import Runtime "mo:core/Runtime";
import Hash "../backend/Hash";

// ICProvenance Auction canister: English reserve auctions with a soft close.
//
// Separate from the provenance backend, so the ledger and the marketplace can change
// independently. Because there are two canisters, nothing spans both atomically:
// - Inside one message, code without an await is atomic. No other message runs in between.
// - Every await is a point where other messages (bids, timers) may run first,
//   so auction state is re-read after it.
// - Settlement is a small saga. The backend lock reserves the artwork, the state is
//   saved before each call to the backend, and failed calls are retried by a timer.
//   The backend's transferByAuction is idempotent, so a retry never sells an artwork twice.
persistent actor Auction {

  // Types

  public type Result<T> = { #ok : T; #err : Text };

  public type State = { #active; #settling; #settled; #unsold; #cancelled };

  // One entry of an auction's bid log, hash-chained like provenance blocks.
  // Hash input: auctionId|index|bidderId|amount|timestamp|previousHash
  public type Bid = {
    index : Nat;
    bidderId : Text; // pseudonym, see `pseudonym`
    amount : Nat; // CHF
    timestamp : Int; // ns since 1970
    previousHash : Text; // "GENESIS" for the first bid
    hash : Text;
  };

  type Auction = {
    id : Nat;
    artworkId : Nat;
    seller : Principal;
    reserve : Nat;
    minIncrement : Nat;
    extension : Int; // soft-close window, ns
    startTime : Int;
    endTime : Int; // moves back when a bid arrives inside the extension window
    highest : ?(Principal, Nat); // private: winner's principal is only revealed in the provenance block
    state : State;
    blockIndex : ?Nat; // provenance block created by the sale
    unlockPending : Bool; // the backend lock still has to be released
  };

  // What everyone can see: no bidder principals, only pseudonyms.
  public type AuctionView = {
    id : Nat;
    artworkId : Nat;
    seller : Principal;
    reserve : Nat;
    minIncrement : Nat;
    extension : Int;
    startTime : Int;
    endTime : Int;
    highestBid : ?Nat;
    leaderId : ?Text;
    bidCount : Nat;
    bidLogHead : Text;
    state : State;
    blockIndex : ?Nat;
  };

  // The part of the provenance backend this canister uses
  type Backend = actor {
    lock : shared (Nat, Nat, Principal) -> async Result<()>;
    unlock : shared (Nat, Nat) -> async Result<()>;
    transferByAuction : shared (Nat, Nat, Principal) -> async Result<Nat>;
    isEligibleBidder : shared query Principal -> async Bool;
    getCertifier : shared query () -> async Principal;
  };

  // Persistent state

  let auctions = Map.empty<Nat, Auction>();
  let bidLogs = Map.empty<Nat, [Bid]>();
  let openByArtwork = Map.empty<Nat, Nat>(); // artworkId -> auction holding its backend lock
  let bidders = Map.empty<Text, Principal>(); // pseudonym -> principal, for the certifier only
  var nextId : Nat = 0;
  var salt : ?Blob = null; // secret, set once from raw_rand
  var backendId : ?Principal = null;
  var certifier : ?Principal = null;

  let GENESIS = "GENESIS";
  let SECOND : Int = 1_000_000_000;
  let RETRY_DELAY : Int = 5 * SECOND;

  // Helpers

  func backend() : Backend {
    let ?id = backendId else Runtime.trap("Auction canister not configured: run scripts/link-canisters.sh");
    actor (Principal.toText(id))
  };

  func unknown(id : Nat) : Text { "Auction " # Nat.toText(id) # " not found" };

  func save(a : Auction) { Map.add(auctions, Nat.compare, a.id, a) };

  func bidsOf(id : Nat) : [Bid] {
    switch (Map.get(bidLogs, Nat.compare, id)) { case (?bids) bids; case null [] };
  };

  func head(bids : [Bid]) : Text {
    if (bids.size() == 0) GENESIS else bids[bids.size() - 1].hash;
  };

  // Per-auction pseudonym: the same for one bidder within an auction, unlinkable across
  // auctions, and unforgeable because it comes from the authenticated caller and a secret salt.
  func pseudonym(p : Principal, id : Nat) : Text {
    let ?s = salt else Runtime.trap("Salt not initialised");
    Hash.sha256Hex(Principal.toText(p) # "|" # Nat.toText(id) # "|" # Hash.toHex(s));
  };

  func bidHash(id : Nat, index : Nat, bidderId : Text, amount : Nat, timestamp : Int, previousHash : Text) : Text {
    Hash.sha256Hex(Nat.toText(id) # "|" # Nat.toText(index) # "|" # bidderId # "|" # Nat.toText(amount) # "|" # Int.toText(timestamp) # "|" # previousHash);
  };

  func appendBid(id : Nat, bidderId : Text, amount : Nat, timestamp : Int) {
    let bids = bidsOf(id);
    let index = bids.size();
    let previousHash = head(bids);
    let bid = { index; bidderId; amount; timestamp; previousHash; hash = bidHash(id, index, bidderId, amount, timestamp, previousHash) };
    Map.add(bidLogs, Nat.compare, id, Array.concat(bids, [bid]));
  };

  func view(a : Auction) : AuctionView {
    let bids = bidsOf(a.id);
    {
      id = a.id;
      artworkId = a.artworkId;
      seller = a.seller;
      reserve = a.reserve;
      minIncrement = a.minIncrement;
      extension = a.extension;
      startTime = a.startTime;
      endTime = a.endTime;
      highestBid = switch (a.highest) { case (?(_, amount)) ?amount; case null null };
      leaderId = if (bids.size() == 0) null else ?bids[bids.size() - 1].bidderId;
      bidCount = bids.size();
      bidLogHead = head(bids);
      state = a.state;
      blockIndex = a.blockIndex;
    };
  };

  // Timers: run `close` for this auction at time `at` (now if `at` has passed).
  // Timers are lost on upgrade; postupgrade sets them again.
  func wakeAt<system>(id : Nat, at : Int) {
    let now = Time.now();
    let delay = if (at > now) Int.abs(at - now) else 0;
    ignore Timer.setTimer<system>(#nanoseconds delay, func() : async () { await close(id) });
  };

  // Setup

  // Link to the provenance backend. Controller only, and only once (scripts/link-canisters.sh).
  public shared ({ caller }) func configure(id : Principal) : async Result<()> {
    if (not Principal.isController(caller)) return #err("Only a controller can configure the auction canister");
    if (backendId != null) return #err("The auction canister is already configured");
    let candidate : Backend = actor (Principal.toText(id));
    let c = await candidate.getCertifier();
    // Re-check after the await: a concurrent configure call may have finished first.
    if (backendId != null) return #err("The auction canister is already configured");
    backendId := ?id;
    certifier := ?c;
    #ok(());
  };

  // Auction lifecycle

  // Start an auction. Only the artwork's current owner can do this: the backend checks it when locking.
  public shared ({ caller }) func createAuction(artworkId : Nat, reserve : Nat, minIncrement : Nat, durationSec : Nat, extensionSec : Nat) : async Result<Nat> {
    if (Principal.isAnonymous(caller)) return #err("Log in to create an auction");
    if (durationSec == 0) return #err("The duration must be positive");
    if (minIncrement == 0) return #err("The minimum increment must be positive");

    // Non-atomic: other messages may run during this await. Only the first answer sets the salt,
    // so pseudonyms never change once bids exist.
    if (salt == null) {
      let bytes = await Random.blob();
      if (salt == null) salt := ?bytes;
    };

    // Atomic check and reservation, so a concurrent createAuction for the same artwork is rejected here.
    if (Map.containsKey(openByArtwork, Nat.compare, artworkId)) return #err("This artwork is already up for auction");
    let id = nextId;
    nextId += 1;
    Map.add(openByArtwork, Nat.compare, artworkId, id);

    // Non-atomic: the backend checks ownership and takes the lock. A reject or trap means
    // the lock was not taken, so it is safe to roll the reservation back.
    let locked : Result<()> = try { await backend().lock(artworkId, id, caller) } catch (e) {
      #err("Provenance canister unreachable: " # Error.message(e));
    };
    switch locked {
      case (#err e) {
        Map.remove(openByArtwork, Nat.compare, artworkId);
        return #err(e);
      };
      case (#ok) {};
    };

    let now = Time.now();
    let auction : Auction = {
      id;
      artworkId;
      seller = caller;
      reserve;
      minIncrement;
      extension = extensionSec * SECOND;
      startTime = now;
      endTime = now + durationSec * SECOND;
      highest = null;
      state = #active;
      blockIndex = null;
      unlockPending = false;
    };
    save(auction);
    wakeAt<system>(id, auction.endTime);
    #ok(id);
  };

  // Place a bid. It must be at least the reserve, or the highest bid plus the minimum increment.
  public shared ({ caller }) func placeBid(id : Nat, amount : Nat) : async Result<()> {
    if (Principal.isAnonymous(caller)) return #err("Log in to bid");
    if (not Map.containsKey(auctions, Nat.compare, id)) return #err(unknown(id));

    // Non-atomic: other bids, or the close, may be processed during this await.
    let eligible = try { await backend().isEligibleBidder(caller) } catch (_) {
      return #err("Provenance canister unreachable, please try again");
    };
    if (not eligible) return #err("Only users registered by the certifier can bid");

    // Atomic from here on (no await). Re-read the auction because it may have changed during the await.
    // Consensus orders all calls, so of two equal bids the second fails the increment check.
    let ?a = Map.get(auctions, Nat.compare, id) else return #err(unknown(id));
    let now = Time.now();
    if (a.state != #active or now >= a.endTime) return #err("This auction has closed");
    if (caller == a.seller) return #err("Sellers cannot bid on their own artwork");
    let min = switch (a.highest) {
      case null a.reserve;
      case (?(_, highest)) highest + a.minIncrement;
    };
    if (amount < min) return #err("Bid at least " # Nat.toText(min) # " CHF");

    let bidderId = pseudonym(caller, id);
    Map.add(bidders, Text.compare, bidderId, caller);
    appendBid(id, bidderId, amount, now);
    // Soft close: a bid inside the extension window pushes the end back.
    // The pending timer will see the later end time and wait again.
    let endTime = if (a.endTime - now < a.extension) now + a.extension else a.endTime;
    save({ a with highest = ?(caller, amount); endTime = endTime });
    #ok(());
  };

  // Cancel an auction that has no bids yet (seller only).
  public shared ({ caller }) func cancelAuction(id : Nat) : async Result<()> {
    let ?a = Map.get(auctions, Nat.compare, id) else return #err(unknown(id));
    if (caller != a.seller) return #err("Only the seller can cancel this auction");
    if (a.state != #active) return #err("Only an active auction can be cancelled");
    if (a.highest != null) return #err("An auction with bids cannot be cancelled");
    // Saved before the await, so no bid can be accepted from here on.
    save({ a with state = #cancelled; unlockPending = true });
    await unlockArtwork(id);
    #ok(());
  };

  // Close or settle an auction whose time is up. Anyone may call this: it runs the same
  // code as the timer, so a stuck settlement can be pushed forward by hand.
  public func settle(id : Nat) : async Result<State> {
    let ?a = Map.get(auctions, Nat.compare, id) else return #err(unknown(id));
    if (a.state == #active and Time.now() < a.endTime) return #err("The auction is still running");
    await close(id);
    let ?updated = Map.get(auctions, Nat.compare, id) else return #err(unknown(id));
    #ok(updated.state);
  };

  // Moves an auction towards its final state. Safe to run any number of times,
  // and concurrently: the timer, `settle` and retries all end up here.
  func close(id : Nat) : async () {
    let ?a = Map.get(auctions, Nat.compare, id) else return;
    switch (a.state) {
      case (#active) {
        if (Time.now() < a.endTime) return wakeAt<system>(id, a.endTime); // end was extended
        switch (a.highest) {
          case null {
            save({ a with state = #unsold; unlockPending = true }); // saved before the await
            await unlockArtwork(id);
          };
          case (?_) {
            save({ a with state = #settling }); // saved before the await
            await transfer(id);
          };
        };
      };
      case (#settling) await transfer(id);
      case (#unsold or #cancelled) if (a.unlockPending) await unlockArtwork(id);
      case (#settled) {};
    };
  };

  // Hand the artwork to the winner in the provenance ledger.
  // Idempotent on the backend, so it is retried by timer until it succeeds.
  func transfer(id : Nat) : async () {
    let ?a = Map.get(auctions, Nat.compare, id) else return;
    let ?(winner, _) = a.highest else return;
    let result = try { await backend().transferByAuction(a.artworkId, id, winner) } catch (_) {
      return wakeAt<system>(id, Time.now() + RETRY_DELAY);
    };
    switch result {
      case (#ok index) {
        let ?current = Map.get(auctions, Nat.compare, id) else return; // re-read after the await
        save({ current with state = #settled; blockIndex = ?index });
        Map.remove(openByArtwork, Nat.compare, a.artworkId);
      };
      // Should not happen while the lock is held. Keep #settling and retry, so it stays visible.
      case (#err _) wakeAt<system>(id, Time.now() + RETRY_DELAY);
    };
  };

  // Release the backend lock after an unsold or cancelled auction.
  // Idempotent on the backend, so it is retried by timer until it succeeds.
  func unlockArtwork(id : Nat) : async () {
    let ?a = Map.get(auctions, Nat.compare, id) else return;
    let released = try {
      switch (await backend().unlock(a.artworkId, id)) { case (#ok) true; case (#err _) false };
    } catch (_) { false };
    if (not released) return wakeAt<system>(id, Time.now() + RETRY_DELAY);
    let ?current = Map.get(auctions, Nat.compare, id) else return; // re-read after the await
    save({ current with unlockPending = false });
    Map.remove(openByArtwork, Nat.compare, a.artworkId);
  };

  // Timers do not survive an upgrade: set them again for every auction that is still in progress.
  system func postupgrade() {
    for (a in Map.values(auctions)) {
      if (a.state == #active or a.state == #settling or a.unlockPending) wakeAt<system>(a.id, a.endTime);
    };
  };

  // Queries

  public query func getAuction(id : Nat) : async ?AuctionView {
    switch (Map.get(auctions, Nat.compare, id)) { case (?a) ?view(a); case null null };
  };

  public query func listAuctions() : async [AuctionView] {
    Iter.toArray(Iter.map<Auction, AuctionView>(Map.values(auctions), view));
  };

  public query func getBids(id : Nat) : async [Bid] { bidsOf(id) };

  // The caller's own pseudonym in an auction, so the frontend can show "you are leading".
  public shared query ({ caller }) func myBidderId(id : Nat) : async ?Text {
    if (salt == null or Principal.isAnonymous(caller)) null else ?pseudonym(caller, id);
  };

  // Verify an auction's bid log: indexes, links and hashes, plus increasing amounts.
  // Returns the number of bids checked, or which bid failed and why.
  public query func verifyBidLog(id : Nat) : async Result<Nat> {
    if (not Map.containsKey(auctions, Nat.compare, id)) return #err(unknown(id));
    let bids = bidsOf(id);
    var expectedIndex = 0;
    var previousHash = GENESIS;
    var previousAmount = 0;
    for (bid in bids.vals()) {
      let at = "Bid " # Nat.toText(expectedIndex) # ": ";
      if (bid.index != expectedIndex) return #err(at # "wrong index");
      if (bid.previousHash != previousHash) return #err(at # "previousHash does not match the bid before");
      if (bid.hash != bidHash(id, bid.index, bid.bidderId, bid.amount, bid.timestamp, bid.previousHash)) return #err(at # "hash does not match its contents");
      if (bid.index > 0 and bid.amount <= previousAmount) return #err(at # "amount does not increase");
      previousHash := bid.hash;
      previousAmount := bid.amount;
      expectedIndex += 1;
    };
    #ok(bids.size());
  };

  // Who is behind each pseudonym in an auction (certifier only).
  public shared query ({ caller }) func revealBidders(id : Nat) : async Result<[(Text, Principal)]> {
    if (certifier != ?caller) return #err("Only the certifier can reveal bidders");
    if (not Map.containsKey(auctions, Nat.compare, id)) return #err(unknown(id));
    let seen = Map.empty<Text, Principal>();
    for (bid in bidsOf(id).vals()) {
      switch (Map.get(bidders, Text.compare, bid.bidderId)) {
        case (?p) Map.add(seen, Text.compare, bid.bidderId, p);
        case null {};
      };
    };
    #ok(Iter.toArray(Map.entries(seen)));
  };
};
