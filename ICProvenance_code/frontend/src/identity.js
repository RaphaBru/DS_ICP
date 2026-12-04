import { SignIdentity } from '@icp-sdk/core/agent';
import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha2';

// A minimal secp256k1 identity for the local demo PEM files.
//
// It signs exactly like Secp256k1KeyIdentity from '@icp-sdk/core/identity/secp256k1',
// but that module also bundles asn1js, BIP-32 and BIP-39 (seed phrases), which this
// app never uses: importing it roughly doubled the size of the JavaScript bundle.
// @noble/curves and @noble/hashes are already part of the agent, so this adds nothing.

// DER prefix of a SubjectPublicKeyInfo for an uncompressed secp256k1 key:
// SEQUENCE { SEQUENCE { OID ecPublicKey, OID secp256k1 }, BIT STRING (65 bytes) }
const SPKI_PREFIX = Uint8Array.from([
  0x30, 0x56, 0x30, 0x10, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x05, 0x2b, 0x81, 0x04,
  0x00, 0x0a, 0x03, 0x42, 0x00,
]);
const SECP256K1_OID = [0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x0a];

class PublicKey {
  constructor(raw) {
    this.rawKey = raw;
    this.derKey = new Uint8Array(SPKI_PREFIX.length + raw.length);
    this.derKey.set(SPKI_PREFIX);
    this.derKey.set(raw, SPKI_PREFIX.length);
  }
  toDer() {
    return this.derKey;
  }
  toRaw() {
    return this.rawKey;
  }
}

class Secp256k1Identity extends SignIdentity {
  #secretKey;
  #publicKey;

  constructor(secretKey) {
    super();
    this.#secretKey = secretKey;
    this.#publicKey = new PublicKey(secp256k1.getPublicKey(secretKey, false));
  }

  getPublicKey() {
    return this.#publicKey;
  }

  async sign(data) {
    return secp256k1.sign(sha256(data), this.#secretKey).toCompactRawBytes();
  }
}

// Reads an "EC PRIVATE KEY" PEM (SEC1 DER, as written by `openssl ec`) and returns
// an identity for it. The 32-byte secret sits at a fixed offset in that structure.
export function identityFromPem(pem) {
  const body = pem.replace(/-----(BEGIN|END) EC PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  // SEQUENCE { INTEGER 1, OCTET STRING (32 bytes) ... }
  if (
    der[0] !== 0x30 ||
    der[2] !== 0x02 ||
    der[3] !== 0x01 ||
    der[4] !== 0x01 ||
    der[5] !== 0x04 ||
    der[6] !== 0x20
  ) {
    throw new Error('Unsupported PEM: expected an EC private key');
  }
  const hasOid = der.some((_, i) => SECP256K1_OID.every((byte, j) => der[i + j] === byte));
  if (!hasOid) throw new Error('Unsupported PEM: the key is not on the secp256k1 curve');
  return new Secp256k1Identity(der.slice(7, 39));
}
