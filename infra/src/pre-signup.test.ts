import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IdentityClient } from './auth';
import { createTrigger, type PreSignUpEvent } from './pre-signup';

const refusal = (name: string, message = name) => Object.assign(new Error(message), { name });
type Input = Record<string, unknown>;

const EMAIL = 'olena@example.com';
const KNOWN = 'known-user';
let answers: Record<string, (input: Input) => unknown>;
let asked: [string, Input][];
const idp = {
  send: async (command: { input: Input }) => {
    const { name } = command.constructor;
    asked.push([name, command.input]);
    return answers[name](command.input);
  },
} as unknown as IdentityClient;
const trigger = createTrigger(idp);

const google = (
  attributes: Record<string, string> = { email: EMAIL, email_verified: 'true' },
): PreSignUpEvent => ({
  triggerSource: 'PreSignUp_ExternalProvider',
  userPoolId: 'eu-north-1_pool',
  // A case-insensitive pool lowers the provider's name with the rest.
  userName: 'google_1076915035',
  request: { userAttributes: attributes },
  response: {},
});
const linkedTo = (username: string) => [
  'AdminLinkProviderForUserCommand',
  {
    UserPoolId: 'eu-north-1_pool',
    DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: username },
    SourceUser: {
      ProviderName: 'Google',
      ProviderAttributeName: 'Cognito_Subject',
      ProviderAttributeValue: '1076915035',
    },
  },
];

beforeEach(() => {
  asked = [];
  answers = {
    AdminCreateUserCommand: () => ({ User: { Username: 'new-user' } }),
    AdminGetUserCommand: () => ({ Username: KNOWN }),
    AdminLinkProviderForUserCommand: () => ({}),
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('a first Google sign-in', () => {
  // R-AUTH-1.
  it('is linked to the account its address already has', async () => {
    answers.AdminCreateUserCommand = () => {
      throw refusal('UsernameExistsException');
    };
    const event = google();
    expect(await trigger(event)).toBe(event);
    expect(asked.at(-1)).toEqual(linkedTo(KNOWN));
  });

  it('opens an account for an address that has none, and is linked to it', async () => {
    await trigger(google({ email: 'Olena@Example.com', email_verified: 'true' }));
    expect(asked).toEqual([
      [
        'AdminCreateUserCommand',
        {
          UserPoolId: 'eu-north-1_pool',
          Username: EMAIL,
          UserAttributes: [{ Name: 'email', Value: EMAIL }],
          MessageAction: 'SUPPRESS',
        },
      ],
      linkedTo('new-user'),
    ]);
  });

  // Cognito may call a slow trigger again, after the first call has made the link.
  it('goes through when the link is already there, and only then', async () => {
    const event = google();
    const refuse = (message: string) => () => {
      throw refusal('InvalidParameterException', message);
    };
    answers.AdminLinkProviderForUserCommand = refuse(
      'SourceUser is already linked to DestinationUser',
    );
    expect(await trigger(event)).toBe(event);
    answers.AdminLinkProviderForUserCommand = refuse('SourceUser is already linked');
    await expect(trigger(event)).rejects.toThrow(/^auth\.unavailable$/);
  });

  it.each([
    ['an address Google reports as unverified', { email: EMAIL, email_verified: 'false' }],
    ['an address Google says nothing about', { email: EMAIL }],
    ['no address', { email_verified: 'true' }],
  ])('is refused with a key for %s, and makes no account', async (_, attributes) => {
    await expect(trigger(google(attributes as Record<string, string>))).rejects.toThrow(
      /^auth\.emailUnverified$/,
    );
    expect(asked).toEqual([]);
  });

  it('is refused from a provider this does not know', async () => {
    const other = { ...google(), userName: 'signinwithapple_0001' };
    await expect(trigger(other)).rejects.toThrow(/^auth\.unavailable$/);
    expect(asked).toEqual([]);
  });

  // Cognito puts the message in the address the browser is sent to.
  it('fails with a key and no detail when Cognito does, and logs no address', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    logged.mockClear();
    answers.AdminLinkProviderForUserCommand = () => {
      throw refusal('AccessDeniedException', 'role/x is not authorized');
    };
    await expect(trigger(google())).rejects.toThrow(/^auth\.unavailable$/);
    const text = inspect(logged.mock.calls);
    expect(text).toContain('AccessDeniedException');
    expect(text).not.toContain(EMAIL);
  });
});

// The relay creates users, and so does this trigger: both come back through it.
it('lets a user the relay creates through, untouched', async () => {
  const event = { ...google({ email: EMAIL }), triggerSource: 'PreSignUp_AdminCreateUser' };
  expect(await trigger(event)).toBe(event);
  expect(asked).toEqual([]);
});
