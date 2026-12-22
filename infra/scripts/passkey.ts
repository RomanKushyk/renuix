// A passkey in software, for the live check alone: what a phone's authenticator answers (WebAuthn
// Level 3, §5.1), with ES256 and no attestation, as Cognito asks for none.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const b64 = (bytes: Buffer) => bytes.toString('base64url');
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest();

/** CBOR for the little a registration holds: small integers, byte and text strings, maps. */
type Cbor = number | string | Buffer | Map<number | string, Cbor>;
const head = (major: number, n: number) =>
  n < 24
    ? Buffer.from([(major << 5) | n])
    : n < 256
      ? Buffer.from([(major << 5) | 24, n])
      : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
const cbor = (value: Cbor): Buffer => {
  if (typeof value === 'number') return value < 0 ? head(1, -1 - value) : head(0, value);
  if (typeof value === 'string') return Buffer.concat([head(3, value.length), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const pairs = [...value].flatMap(([k, v]) => [cbor(k), cbor(v)]);
  return Buffer.concat([head(5, value.size), ...pairs]);
};

// Bitwarden's, so the list has a provider to name.
const AAGUID = Buffer.from('d548826e79b4db40a3d811116f7e8349', 'hex');
const USER_PRESENT_AND_VERIFIED = 0x05;
const HOLDS_A_CREDENTIAL = 0x40;

export const createPasskey = (rpId: string) => {
  const id = randomBytes(32);
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  let uses = 0;

  const clientData = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: `https://${rpId}`, crossOrigin: false }));
  const authenticatorData = (flags: number, rest = Buffer.alloc(0)) => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(uses++);
    return Buffer.concat([sha256(rpId), Buffer.from([flags]), count, rest]);
  };

  return {
    id: b64(id),
    /** Answers `navigator.credentials.create`. */
    register(options: { challenge: string }) {
      const { x, y } = publicKey.export({ format: 'jwk' });
      const key = cbor(
        new Map<number, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(x!, 'base64url')],
          [-3, Buffer.from(y!, 'base64url')],
        ]),
      );
      const credential = Buffer.concat([AAGUID, Buffer.from([0, id.length]), id, key]);
      const authData = authenticatorData(
        USER_PRESENT_AND_VERIFIED | HOLDS_A_CREDENTIAL,
        credential,
      );
      const attestation = new Map<string, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ]);
      return {
        id: b64(id),
        rawId: b64(id),
        type: 'public-key',
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData('webauthn.create', options.challenge)),
          authenticatorData: b64(authData),
          attestationObject: b64(cbor(attestation)),
          transports: ['internal'],
        },
      };
    },
    /** Answers `navigator.credentials.get`. */
    authenticate(options: { challenge: string }) {
      const client = clientData('webauthn.get', options.challenge);
      const authData = authenticatorData(USER_PRESENT_AND_VERIFIED);
      return {
        id: b64(id),
        rawId: b64(id),
        type: 'public-key',
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(client),
          authenticatorData: b64(authData),
          signature: b64(sign('sha256', Buffer.concat([authData, sha256(client)]), privateKey)),
        },
      };
    },
  };
};
