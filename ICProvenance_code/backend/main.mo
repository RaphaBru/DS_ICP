import Text "mo:base/Text";
import Time "mo:base/Time";
import Array "mo:base/Array";
import Sha256 "mo:sha2/Sha256";

persistent actor {

    // Data types

    type TransferType = {
        #certification;
        #auction;
    };

    type Certifier = {
        #human : Principal;
        #platform;
    };

    type Block = {
        index : Nat;
        owner : Principal;
        timestamp : Int;
        transferType : TransferType;
        certifier : Certifier;
        previousHash : Text;
        hash : Text;
    };

    type Artwork = {
        id : Nat;
        title : Text;
        artist : Text;
        year : Nat;
        description : Text;
        history : [Block];
    };

    // Persistent artwork storage
    var artworks : [Artwork] = [];

    // Calculate the SHA-256 hash of a block
    func calculateHash(
        index : Nat,
        owner : Principal,
        timestamp : Int,
        transferType : TransferType,
        certifier : Certifier,
        previousHash : Text
    ) : Text {
        let data = debug_show(
            (index, owner, timestamp, transferType, certifier, previousHash)
        );

        let hash = Sha256.fromBlob(Text.encodeUtf8(data));

        return debug_show(hash);
    };

    // Create a timestamped block linked to its predecessor
    func createBlock(
        index : Nat,
        owner : Principal,
        transferType : TransferType,
        certifier : Certifier,
        previousHash : Text
    ) : Block {
        let timestamp = Time.now();
        let hash = calculateHash(
            index, owner, timestamp, transferType, certifier, previousHash
        );

        return {
            index = index;
            owner = owner;
            timestamp = timestamp;
            transferType = transferType;
            certifier = certifier;
            previousHash = previousHash;
            hash = hash;
        };
    };

    // Register an artwork with its initial ownership record
    public shared ({ caller }) func registerArtwork(
        title : Text,
        artist : Text,
        year : Nat,
        description : Text,
        owner : Principal
    ) : async Nat {
        let genesisBlock = createBlock(
            0, owner, #certification, #human(caller), "GENESIS"
        );

        let artwork : Artwork = {
            id = artworks.size();
            title = title;
            artist = artist;
            year = year;
            description = description;
            history = [genesisBlock];
        };

        artworks := Array.append(artworks, [artwork]);

        return artwork.id;
    };

    // Append a new ownership record to an existing artwork
    public shared ({ caller }) func transferOwnership(
        artworkId : Nat,
        newOwner : Principal
    ) : async Bool {

        if (artworkId >= artworks.size()) {
            return false;
        };

        let artwork = artworks[artworkId];
        let lastBlock = artwork.history[artwork.history.size() - 1];

        let newBlock = createBlock(
            artwork.history.size(),
            newOwner,
            #certification,
            #human(caller),
            lastBlock.hash
        );

        let updatedArtwork : Artwork = {
            artwork with history = Array.append(artwork.history, [newBlock]);
        };

        artworks := Array.tabulate<Artwork>(
            artworks.size(),
            func(i : Nat) : Artwork {
                if (i == artworkId) updatedArtwork
                else artworks[i]
            }
        );

        return true;
    };

    // Verify the integrity of an artwork's provenance chain
    public query func verifyChain(artworkId : Nat) : async Bool {

        if (artworkId >= artworks.size()) {
            return false;
        };

        let history = artworks[artworkId].history;
        var previousHash = "GENESIS";

        for (block in history.vals()) {

            // Check the link to the previous block
            if (block.previousHash != previousHash) {
                return false;
            };

            // Recalculate and verify the block hash
            let expectedHash = calculateHash(
                block.index,
                block.owner,
                block.timestamp,
                block.transferType,
                block.certifier,
                block.previousHash
            );

            if (block.hash != expectedHash) {
                return false;
            };

            previousHash := block.hash;
        };

        return true;
    };

    // Retrieve all artworks including their ownership histories
    public query func getArtworks() : async [Artwork] {
        return artworks;
    };
};