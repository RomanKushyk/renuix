// Cognito asks this before it makes a user. A first Google sign-in is linked here to the one account
// its address has, or to one opened for it: afterwards it would already be a second account (Auth).
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminLinkProviderForUserCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { allowListOf } from './allow-list';
import type { IdentityClient } from './auth';

export type PreSignUpEvent = {
  triggerSource: string;
  userPoolId: string;
  userName: string;
  request: { userAttributes: Record<string, string> };
  response: object;
};

// Cognito puts the message in the URL the browser is sent to, where the relay reads the key.
const UNVERIFIED = 'auth.emailUnverified';
const UNAVAILABLE = 'auth.unavailable';
const REFUSED = 'auth.googleRefused';
// Cognito may call a slow trigger again, and has only this message for a link that call finds made.
const LINKED = 'SourceUser is already linked to DestinationUser';

export const createTrigger = (idp: IdentityClient, allowed: (email: string) => boolean) => {
  /** The username of the account an address has, opened if it has none. */
  const accountOf = async (pool: string, email: string) => {
    const create = new AdminCreateUserCommand({
      UserPoolId: pool,
      Username: email,
      UserAttributes: [{ Name: 'email', Value: email }],
      MessageAction: 'SUPPRESS',
    });
    try {
      return (await idp.send(create)).User?.Username;
    } catch (err) {
      if ((err as Error).name !== 'UsernameExistsException') throw err;
      const known = new AdminGetUserCommand({ UserPoolId: pool, Username: email });
      return (await idp.send(known)).Username;
    }
  };

  const link = async ({ userPoolId, userName }: PreSignUpEvent, email: string) => {
    // `<provider>_<id>`, in lower case, as the pool is case-insensitive.
    const id = /^google_(.+)$/i.exec(userName)?.[1];
    if (!id) throw new Error('the sign-up is not from Google');
    await idp.send(
      new AdminLinkProviderForUserCommand({
        UserPoolId: userPoolId,
        DestinationUser: {
          ProviderName: 'Cognito',
          ProviderAttributeValue: await accountOf(userPoolId, email),
        },
        SourceUser: {
          ProviderName: 'Google',
          ProviderAttributeName: 'Cognito_Subject',
          ProviderAttributeValue: id,
        },
      }),
    );
  };

  return async (event: PreSignUpEvent) => {
    // The relay's own users pass through here too, and so do the ones made above.
    if (event.triggerSource !== 'PreSignUp_ExternalProvider') return event;
    const { email, email_verified: verified } = event.request.userAttributes;
    if (!email || verified !== 'true') throw new Error(UNVERIFIED);
    // Before the account is made, so a refused address is kept nowhere.
    if (!allowed(email)) throw new Error(REFUSED);
    try {
      await link(event, email.toLowerCase());
    } catch (err) {
      if ((err as Error).message === LINKED) return event;
      console.error('a Google sign-in was not linked', err);
      throw new Error(UNAVAILABLE);
    }
    return event;
  };
};

export const handler = createTrigger(
  new CognitoIdentityProviderClient({}),
  allowListOf(process.env.ALLOWED_EMAILS),
);
