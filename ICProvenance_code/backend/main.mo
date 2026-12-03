import Map "mo:core/Map";
import Nat "mo:core/Nat";
import Int "mo:core/Int";
import Principal "mo:core/Principal";
import Time "mo:core/Time";
import Array "mo:core/Array";
import Iter "mo:core/Iter";
import Hash "Hash";

// ICProvenance backend: the provenance ledger.
// The certifier's principal is passed in at deploy time (init_args in icp.yaml).
persistent actor class Backend(initCertifier : Principal) {

    // Data types

    public type TransferType = {
        #certification;
        #auction;
    };

    public type Certifier = {
        #human : Principal;
        #platform;
    };

    public type Block = {
        index : Nat;
        owner : Principal;
        ownershipDate : Int; // when the owner acquired the artwork (ns since 1970, may be in the past)
        timestamp : Int; // when this block was added to the chain (Time.now(), ns)
        transferType : TransferType;
        certifier : Certifier;
        previousHash : Text; // "GENESIS" for block 0
        hash : Text;
    };

    public type Artwork = {
        id : Nat;
        title : Text;
        artist : Text;
        year : Nat;
        description : Text;
        history : [Block];
    };

    // An artwork plus the registered names of its owners, for the certifier.
    // ownerNames[i] is the name of history[i].owner, or null if none is registered.
    public type ArtworkWithNames = {
        artwork : Artwork;
        ownerNames : [?Text];
    };

    public type Result<T> = { #ok : T; #err : Text };

    // Where a block comes from. Each source fixes both transferType and
    // certifier, so the two fields can never contradict each other.
    type Source = { #certifiedBy : Principal; #auctionSale };

    // Persistent state

    let certifier : Principal = initCertifier;
    let artworks = Map.empty<Nat, Artwork>();
    var nextId : Nat = 0;

    // Registered names of users, visible only to the certifier.
    // Kept outside the blocks, because the chain is visible to everyone.
    let names = Map.empty<Principal, Text>();

    let GENESIS = "GENESIS";

    // Hashing
    // Hash input: these fields joined with "|" in exactly this order:
    //   artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash
    // transferType is "certification" or "auction"; certifier is a principal or "platform".
    // frontend/src/verifyChain.js builds the identical string to check the chain in the browser.

    func transferTypeText(t : TransferType) : Text {
        switch t {
            case (#certification) "certification";
            case (#auction) "auction";
        }
    };

    func certifierText(c : Certifier) : Text {
        switch c {
            case (#human p) Principal.toText(p);
            case (#platform) "platform";
        }
    };

    // Calculate the SHA-256 hash of a block, as hex
    func calculateHash(
        artworkId : Nat,
        index : Nat,
        owner : Principal,
        ownershipDate : Int,
        timestamp : Int,
        transferType : TransferType,
        cert : Certifier,
        previousHash : Text,
    ) : Text {
        let data = Nat.toText(artworkId) # "|" # Nat.toText(index) # "|" # Principal.toText(owner) # "|" # Int.toText(ownershipDate) # "|" # Int.toText(timestamp) # "|" # transferTypeText(transferType) # "|" # certifierText(cert) # "|" # previousHash;
        Hash.sha256Hex(data)
    };

    // Append a timestamped block linked to its predecessor.
    // This is the only place where blocks are created.
    func appendBlock(artworkId : Nat, newOwner : Principal, ownershipDate : Int, source : Source) : Result<Nat> {
        switch (Map.get(artworks, Nat.compare, artworkId)) {
            case null { #err("Artwork " # Nat.toText(artworkId) # " not found") };
            case (?artwork) {
                let (transferType, cert) : (TransferType, Certifier) = switch source {
                    case (#certifiedBy p) (#certification, #human p);
                    case (#auctionSale) (#auction, #platform);
                };
                let index = artwork.history.size();
                let previousHash = if (index == 0) GENESIS else artwork.history[index - 1].hash;
                let timestamp = Time.now();
                let hash = calculateHash(artworkId, index, newOwner, ownershipDate, timestamp, transferType, cert, previousHash);
                let block : Block = {
                    index;
                    owner = newOwner;
                    ownershipDate;
                    timestamp;
                    transferType;
                    certifier = cert;
                    previousHash;
                    hash;
                };
                Map.add(artworks, Nat.compare, artworkId, { artwork with history = Array.concat(artwork.history, [block]) });
                #ok(index)
            };
        }
    };

    // Record a finished auction sale. Only transferByAuction calls this.
    func recordAuctionSale(artworkId : Nat, winner : Principal) : Result<Nat> {
        appendBlock(artworkId, winner, Time.now(), #auctionSale)
    };

    func isCertifier(p : Principal) : Bool { p == certifier };

    func currentOwner(artwork : Artwork) : ?Principal {
        let n = artwork.history.size();
        if (n == 0) null else ?artwork.history[n - 1].owner
    };

    // Register an artwork with its initial ownership record (certifier only).
    // Returns the new artwork ID.
    public shared ({ caller }) func registerArtwork(
        title : Text,
        artist : Text,
        year : Nat,
        description : Text,
        owner : Principal,
        ownershipDate : Int,
    ) : async Result<Nat> {
        if (not isCertifier(caller)) return #err("Only the certifier can register artworks");
        if (Principal.isAnonymous(owner)) return #err("The owner cannot be the anonymous principal");
        let id = nextId;
        nextId += 1;
        Map.add(artworks, Nat.compare, id, { id; title; artist; year; description; history = [] });
        switch (appendBlock(id, owner, ownershipDate, #certifiedBy caller)) {
            case (#ok _) #ok(id);
            case (#err e) #err(e);
        }
    };

    // Record a transfer that happened outside the platform (certifier only).
    // Returns the index of the new block.
    public shared ({ caller }) func certifyTransfer(artworkId : Nat, newOwner : Principal, ownershipDate : Int) : async Result<Nat> {
        if (not isCertifier(caller)) return #err("Only the certifier can certify transfers");
        if (Principal.isAnonymous(newOwner)) return #err("The new owner cannot be the anonymous principal");
        if (Map.containsKey(locks, Nat.compare, artworkId)) return #err("This artwork is up for auction; transfers are blocked until the auction ends");
        appendBlock(artworkId, newOwner, ownershipDate, #certifiedBy caller)
    };

    // Register (or update) the name behind a principal (certifier only)
    public shared ({ caller }) func registerName(user : Principal, name : Text) : async Result<()> {
        if (not isCertifier(caller)) return #err("Only the certifier can register names");
        if (Principal.isAnonymous(user)) return #err("Cannot register a name for the anonymous principal");
        if (name == "") return #err("The name cannot be empty");
        Map.add(names, Principal.compare, user, name);
        #ok(())
    };

    // An artwork's provenance with each owner's registered name (certifier only)
    public shared query ({ caller }) func getArtworkWithNames(artworkId : Nat) : async Result<ArtworkWithNames> {
        if (not isCertifier(caller)) return #err("Only the certifier can see registered names");
        switch (Map.get(artworks, Nat.compare, artworkId)) {
            case null { #err("Artwork " # Nat.toText(artworkId) # " not found") };
            case (?artwork) {
                let ownerNames = Array.map<Block, ?Text>(artwork.history, func(b) { Map.get(names, Principal.compare, b.owner) });
                #ok({ artwork; ownerNames })
            };
        }
    };

    // Retrieve all artworks including their ownership histories
    public query func getArtworks() : async [Artwork] {
        Iter.toArray(Map.values(artworks))
    };

    // Retrieve one artwork, for the provenance pop-up
    public query func getArtwork(artworkId : Nat) : async ?Artwork {
        Map.get(artworks, Nat.compare, artworkId)
    };

    // Artworks whose current owner is the caller ("My Collection")
    public shared query ({ caller }) func getMyCollection() : async [Artwork] {
        Array.filter<Artwork>(Iter.toArray(Map.values(artworks)), func(a) { currentOwner(a) == ?caller })
    };

    // Verify the integrity of an artwork's provenance chain.
    // Returns the number of blocks checked, or which block failed and why.
    public query func verifyChain(artworkId : Nat) : async Result<Nat> {
        switch (Map.get(artworks, Nat.compare, artworkId)) {
            case null { #err("Artwork " # Nat.toText(artworkId) # " not found") };
            case (?artwork) {
                var expectedIndex = 0;
                var expectedPrev = GENESIS;
                for (block in artwork.history.vals()) {
                    let at = "Block " # Nat.toText(expectedIndex) # ": ";
                    // Check the position and the link to the previous block
                    if (block.index != expectedIndex) return #err(at # "wrong index");
                    if (block.previousHash != expectedPrev) return #err(at # "previousHash does not match the block before");
                    // Recalculate and verify the block hash
                    let expectedHash = calculateHash(artworkId, block.index, block.owner, block.ownershipDate, block.timestamp, block.transferType, block.certifier, block.previousHash);
                    if (block.hash != expectedHash) return #err(at # "hash does not match its contents");
                    expectedPrev := block.hash;
                    expectedIndex += 1;
                };
                #ok(artwork.history.size())
            };
        }
    };

    // Auction integration
    // The separate Auction canister is the only caller allowed to lock, transfer or
    // unlock an artwork. Ownership is always checked against this canister's own data,
    // not taken from the caller. No method below contains an await, so each one runs
    // atomically: no other message can run in the middle of it.

    var auctionCanister : ?Principal = null;
    let locks = Map.empty<Nat, Nat>(); // artworkId -> ID of the auction holding the lock
    let auctionSales = Map.empty<Nat, Nat>(); // auctionId -> index of the block its sale created

    func isAuctionCanister(p : Principal) : Bool { auctionCanister == ?p };

    // Link the Auction canister. Controller only, and only once (scripts/link-canisters.sh).
    public shared ({ caller }) func setAuctionCanister(p : Principal) : async Result<()> {
        if (not Principal.isController(caller)) return #err("Only a controller can set the auction canister");
        if (auctionCanister != null) return #err("The auction canister is already set");
        auctionCanister := ?p;
        #ok(())
    };

    // Reserve an artwork for one auction. Repeating the same call is harmless.
    public shared ({ caller }) func lock(artworkId : Nat, auctionId : Nat, seller : Principal) : async Result<()> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can lock artworks");
        let ?artwork = Map.get(artworks, Nat.compare, artworkId) else return #err("Artwork " # Nat.toText(artworkId) # " not found");
        if (currentOwner(artwork) != ?seller) return #err("Only the current owner can auction this artwork");
        switch (Map.get(locks, Nat.compare, artworkId)) {
            case (?holder) if (holder != auctionId) return #err("This artwork is already up for auction");
            case null {};
        };
        Map.add(locks, Nat.compare, artworkId, auctionId);
        #ok(())
    };

    // Release the lock if this auction holds it. Idempotent: a repeated call changes nothing.
    public shared ({ caller }) func unlock(artworkId : Nat, auctionId : Nat) : async Result<()> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can unlock artworks");
        if (Map.get(locks, Nat.compare, artworkId) == ?auctionId) Map.remove(locks, Nat.compare, artworkId);
        #ok(())
    };

    // Give the artwork to the auction's winner and release the lock.
    // Idempotent: the Auction canister retries until it gets an answer, so a repeated
    // call returns the block created the first time and appends nothing.
    public shared ({ caller }) func transferByAuction(artworkId : Nat, auctionId : Nat, winner : Principal) : async Result<Nat> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can record auction sales");
        switch (Map.get(auctionSales, Nat.compare, auctionId)) {
            case (?index) return #ok(index);
            case null {};
        };
        if (Map.get(locks, Nat.compare, artworkId) != ?auctionId) return #err("Auction " # Nat.toText(auctionId) # " does not hold the lock on artwork " # Nat.toText(artworkId));
        switch (recordAuctionSale(artworkId, winner)) {
            case (#err e) #err(e);
            case (#ok index) {
                Map.add(auctionSales, Nat.compare, auctionId, index);
                Map.remove(locks, Nat.compare, artworkId);
                #ok(index)
            };
        }
    };

    // Can this principal bid? Only users the certifier has registered a name for, and not the certifier.
    public query func isEligibleBidder(p : Principal) : async Bool {
        Map.containsKey(names, Principal.compare, p) and not isCertifier(p)
    };

    public query func getCertifier() : async Principal { certifier };

    // ID of the auction currently holding the artwork's lock, if any
    public query func getLock(artworkId : Nat) : async ?Nat {
        Map.get(locks, Nat.compare, artworkId)
    };

    // Which principal is calling, and is it the certifier?
    // Handy for checking which identity the frontend signs calls with.
    public shared query ({ caller }) func whoAmI() : async { caller : Principal; isCertifier : Bool } {
        { caller; isCertifier = isCertifier(caller) }
    };
};
