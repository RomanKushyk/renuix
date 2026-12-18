import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';

type Resource = { Type: string; Properties?: Record<string, unknown> };
type Template = { Resources: Record<string, Resource> };

// Short tags (!Ref, !Sub) resolve to their plain scalar, as in template.test.ts.
const read = (file: string) => {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const doc = parseDocument(source);
  const resources = Object.entries((doc.toJS() as Template)?.Resources ?? {});
  const ofType = (type: string) => resources.filter(([, r]) => r.Type === type);
  return { source, doc, ofType };
};

describe('the mail stack template', () => {
  it('declares the renuix.com identity with its own MAIL FROM', () => {
    const { doc, ofType } = read('mail.yaml');
    expect(doc.errors).toEqual([]);
    const identities = ofType('AWS::SES::EmailIdentity');
    expect(identities).toHaveLength(1);
    expect(identities[0]?.[1].Properties).toMatchObject({
      EmailIdentity: 'renuix.com',
      MailFromAttributes: { MailFromDomain: 'mail.renuix.com' },
    });
  });

  // R-NFR-12: the sending record counts from the first message, whoever sends it.
  it('publishes bounces and complaints of everything the identity sends', () => {
    const { ofType } = read('mail.yaml');
    const [setId] = ofType('AWS::SES::ConfigurationSet')[0] ?? [];
    expect(setId).toBeDefined();
    expect(ofType('AWS::SES::EmailIdentity')[0]?.[1].Properties).toMatchObject({
      ConfigurationSetAttributes: { ConfigurationSetName: setId },
      // On, it would write to no-reply@, which has no mailbox.
      FeedbackAttributes: { EmailForwardingEnabled: false },
    });
    expect(ofType('AWS::SES::ConfigurationSetEventDestination')[0]?.[1].Properties).toMatchObject({
      ConfigurationSetName: setId,
      EventDestination: {
        Enabled: true,
        MatchingEventTypes: expect.arrayContaining(['bounce', 'complaint']),
        EventBridgeDestination: { EventBusArn: expect.stringMatching(/:event-bus\/default$/) },
      },
    });
  });

  // The repo is public: the account comes from the deploy, never from the file.
  it('names no account ID or hard-coded region', () => {
    const { source } = read('mail.yaml');
    expect(source).not.toMatch(/\b\d{12}\b/);
    expect(source).not.toMatch(/\b(eu|us|ap|sa|ca|me|af)-[a-z]+-\d\b/);
  });

  // One identity per domain and account: a second environment's stack would collide on it.
  it('is the only stack that declares an SES identity', () => {
    expect(read('template.yaml').ofType('AWS::SES::EmailIdentity')).toEqual([]);
  });
});
