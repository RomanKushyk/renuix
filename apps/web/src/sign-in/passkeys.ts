// The browser's side of a passkey: it reads the relay's JSON itself, and is answered here [Web stack].
import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../home/api';
import { passkeyOffered } from '../preferences';

/** Whether this browser can keep a passkey, or use one kept on a phone nearby. */
async function canKeepPasskeys() {
  // An older one lacks a method its types promise, or the whole interface.
  const browser = window.PublicKeyCredential as Partial<typeof PublicKeyCredential> | undefined;
  if (!browser?.parseCreationOptionsFromJSON || !browser.parseRequestOptionsFromJSON) return false;
  const can = await browser.getClientCapabilities?.().catch(() => undefined);
  return can?.passkeyPlatformAuthenticator === true;
}

/** Asked once for a page, before its first screen is drawn, or the button would come in late. */
export const PASSKEYS_HERE = {
  queryKey: ['passkeys-here'],
  queryFn: canKeepPasskeys,
  staleTime: Infinity,
  gcTime: Infinity,
  networkMode: 'always' as const,
};

/** Whether someone who has just signed in with a code may be offered one [Sign-in and settings]. */
export const mayOfferPasskey = async (queryClient: QueryClient) =>
  !passkeyOffered.get() && (await queryClient.ensureQueryData(PASSKEYS_HERE));

const refused = () => new ApiError('auth.passkeyRefused');

const base64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
/** What a password manager's own object may lack, or throw at; the relay does without it. */
function told<T>(ask: () => T) {
  try {
    return ask();
  } catch {
    return undefined;
  }
}
/** `toJSON()` would say it, but it throws on the object 1Password puts in the browser's place. */
const jsonOf = (key: PublicKeyCredential, response: object) => ({
  id: key.id,
  rawId: base64url(key.rawId),
  type: key.type,
  authenticatorAttachment: key.authenticatorAttachment,
  // None are asked for.
  clientExtensionResults: {},
  response: { clientDataJSON: base64url(key.response.clientDataJSON), ...response },
});

/** Signs in with a key the person picks. A closed window and a failed check look the same. */
export async function askForPasskey(options: object, signal: AbortSignal) {
  try {
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(
      options as PublicKeyCredentialRequestOptionsJSON,
    );
    const key = (await navigator.credentials.get({ publicKey, signal })) as PublicKeyCredential;
    const { authenticatorData, signature, userHandle } =
      key.response as AuthenticatorAssertionResponse;
    return jsonOf(key, {
      authenticatorData: base64url(authenticatorData),
      signature: base64url(signature),
      userHandle: userHandle ? base64url(userHandle) : undefined,
    });
  } catch {
    throw refused();
  }
}

/** Makes a key; null when this device has one already, which is no failure. */
export async function makePasskey(options: object) {
  try {
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(
      options as PublicKeyCredentialCreationOptionsJSON,
    );
    const key = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential;
    const response = key.response as AuthenticatorAttestationResponse;
    return jsonOf(key, {
      attestationObject: base64url(response.attestationObject),
      authenticatorData: told(() => base64url(response.getAuthenticatorData())),
      transports: told(() => response.getTransports()),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'InvalidStateError') return null;
    throw refused();
  }
}
