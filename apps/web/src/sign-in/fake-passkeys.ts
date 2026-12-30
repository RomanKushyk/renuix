import { vi } from 'vitest';

/** What a browser with passkeys has and jsdom has not: each case leaves one part out. */
export const WITHOUT = [
  'PublicKeyCredential',
  'getClientCapabilities',
  'a platform authenticator',
  'the JSON methods',
] as const;
/** The same, and the one part a browser may lack with its passkeys still working. */
export type Lacks = (typeof WITHOUT)[number] | 'signalUnknownCredential';
/** What the relay is sent of a new key, and of one that signs in. */
export const MADE = {
  id: 'bmV3LWtleQ',
  rawId: 'bmV3LWtleQ',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: {
    clientDataJSON: 'Y2xpZW50',
    attestationObject: '-_8A',
    authenticatorData: 'YXV0aA',
    transports: ['internal'],
  },
};
export const USED = {
  id: 'a2V5LW9uZQ',
  rawId: 'a2V5LW9uZQ',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: {
    clientDataJSON: 'Y2xpZW50',
    authenticatorData: 'YXV0aA',
    signature: '_-8',
    userHandle: 'b2xlbmE',
  },
};
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64url')).buffer;
export const illegal = () => {
  throw new TypeError('Illegal invocation');
};
/** The key as 1Password's extension hands it over: the browser's own `toJSON` throws on it. */
export const credential = ({ rawId, response, ...key }: typeof MADE | typeof USED) => ({
  ...key,
  rawId: bytes(rawId),
  toJSON: illegal,
  response:
    'signature' in response
      ? {
          clientDataJSON: bytes(response.clientDataJSON),
          authenticatorData: bytes(response.authenticatorData),
          signature: bytes(response.signature),
          userHandle: bytes(response.userHandle),
        }
      : {
          clientDataJSON: bytes(response.clientDataJSON),
          attestationObject: bytes(response.attestationObject),
          getAuthenticatorData: () => bytes(response.authenticatorData),
          getTransports: () => response.transports,
        },
});

/** The mocks are given back also when the browser lacks the part, so a test can say it was not asked. */
export function browser(lacks?: Lacks) {
  const create = vi.fn<
    (asked: CredentialCreationOptions) => Promise<ReturnType<typeof credential>>
  >(async () => credential(MADE));
  const get = vi.fn(async () => credential(USED));
  const signalUnknownCredential = vi.fn<
    (key: { rpId: string; credentialId: string }) => Promise<void>
  >(async () => {});
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create, get } });
  if (lacks !== 'PublicKeyCredential')
    vi.stubGlobal(
      'PublicKeyCredential',
      Object.assign(class PublicKeyCredential {}, {
        ...(lacks !== 'getClientCapabilities' && {
          getClientCapabilities: async () => ({
            passkeyPlatformAuthenticator: lacks !== 'a platform authenticator',
          }),
        }),
        ...(lacks !== 'the JSON methods' && {
          parseCreationOptionsFromJSON: (options: object) => ({ parsed: 'creation', options }),
          parseRequestOptionsFromJSON: (options: object) => ({ parsed: 'request', options }),
        }),
        ...(lacks !== 'signalUnknownCredential' && { signalUnknownCredential }),
      }),
    );
  return { create, get, signalUnknownCredential };
}
export type Passkeys = ReturnType<typeof browser>;

/** The browser gives one error for several causes: a closed window, a failed check, a key here. */
export const thrown = (name: string) => new DOMException('', name);
