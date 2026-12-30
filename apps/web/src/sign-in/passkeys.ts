// The browser's side of a passkey: it reads the relay's JSON itself, and is answered here [Web stack].
import type { QueryClient } from '@tanstack/react-query';
import { ApiError, addPasskey, deletePasskey, readPasskeys, startNewPasskey } from '../home/api';
import { asPerson, checkPerson } from '../home/person';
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

/** Makes a key; null when this device has one already. */
async function makePasskey(options: object, signal?: AbortSignal) {
  try {
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(
      options as PublicKeyCredentialCreationOptionsJSON,
    );
    const key = (await navigator.credentials.create({ publicKey, signal })) as PublicKeyCredential;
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

/** Adds a key to the person's account; false when this device has one already, which is no failure.
 *  Given up, no key is made, and one that is made already is added. */
export const addNewPasskey = (queryClient: QueryClient, signal?: AbortSignal) =>
  asPerson(queryClient, async (userId) => {
    await checkPerson(userId);
    const credential = await makePasskey(await startNewPasskey(), signal);
    if (!credential) return false;
    // The browser's window may have stood open for minutes.
    await checkPerson(userId);
    await addPasskey(credential);
    return true;
  });

/** The person's keys. They are checked after the read, so that a sign-in between the two is seen. */
export const readOwnPasskeys = (queryClient: QueryClient) =>
  asPerson(queryClient, async (userId) => {
    const keys = await readPasskeys();
    await checkPerson(userId);
    return keys;
  });

/** Deletes a key of the person's. In another's name the relay would call it gone already. */
export const deleteOwnPasskey = (queryClient: QueryClient, id: string) =>
  asPerson(queryClient, async (userId) => {
    await checkPerson(userId);
    await deletePasskey(id);
  });

/** Tells the browser that this one key is gone, so that it stops offering it. The list of those that
 *  are left would hide a good key the relay has not listed [Sign-in and settings]. */
export async function forgetPasskey(credentialId: string) {
  const browser = window.PublicKeyCredential as Partial<typeof PublicKeyCredential> | undefined;
  try {
    await browser?.signalUnknownCredential?.({ rpId: window.location.hostname, credentialId });
  } catch {
    // It goes on offering the key, and the relay refuses it.
  }
}
