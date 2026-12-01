import Sha256 "mo:sha2/Sha256";
import Text "mo:core/Text";
import Nat8 "mo:core/Nat8";

// SHA-256 helpers for the provenance chain.
module {
  let hexDigits : [Text] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c", "d", "e", "f"];

  // Turns bytes into a lowercase hex string, e.g. [0x0a, 0xff] -> "0aff".
  public func toHex(bytes : Blob) : Text {
    var out = "";
    for (byte in bytes.vals()) {
      let n = Nat8.toNat(byte);
      out #= hexDigits[n / 16] # hexDigits[n % 16];
    };
    out
  };

  // SHA-256 of the UTF-8 bytes of `input`, as hex.
  public func sha256Hex(input : Text) : Text {
    toHex(Sha256.fromBlob(#sha256, Text.encodeUtf8(input)))
  };
};
