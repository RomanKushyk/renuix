import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import web from '../../apps/web/vite.config.ts';

type Resource = {
  Type: string;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
  Properties?: Record<string, unknown>;
};
type Template = {
  Parameters?: Record<string, unknown>;
  Mappings: { Hosts: Record<string, { Auth: string; Callback: string }> };
  Resources: Record<string, Resource>;
  Outputs?: Record<string, unknown>;
};

// CloudFormation's short tags (!Ref, !Sub) are unknown to `yaml`: they warn, not error, and
// resolve to their plain scalar, which is all these assertions read.
const source = readFileSync(new URL('../template.yaml', import.meta.url), 'utf8');
const doc = parseDocument(source);
const template = doc.toJS() as Template;
const resources = Object.entries(template?.Resources ?? {});

type Event = { Type?: string; Properties?: { ApiId?: string; Method?: string; Path?: string } };

describe('the dev stack template', () => {
  // An empty or unparsed file passes every absence assertion below.
  it('parses, and declares an HTTP API', () => {
    expect(doc.errors).toEqual([]);
    expect(resources.some(([, r]) => r.Type === 'AWS::Serverless::HttpApi')).toBe(true);
  });

  it('routes the health check, the sign-in, the writes and the reads to a function on that API', () => {
    const apis = resources
      .filter(([, r]) => r.Type === 'AWS::Serverless::HttpApi')
      .map(([id]) => id);
    const routes = resources
      .filter(([, r]) => r.Type === 'AWS::Serverless::Function')
      .flatMap(([, r]) => Object.values((r.Properties?.Events ?? {}) as Record<string, Event>))
      .filter((e) => e.Type === 'HttpApi' && apis.includes(e.Properties?.ApiId ?? ''))
      .map((e) => `${e.Properties?.Method} ${e.Properties?.Path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        'GET /health',
        'POST /auth/google/start',
        'POST /auth/google/verify',
        'GET /auth/passkeys',
        'POST /auth/passkey/delete',
        'POST /mutations',
        'GET /homes',
        'GET /homes/{homeId}/nodes',
        'GET /homes/{homeId}/replacements',
        'GET /homes/{homeId}/coefficients',
      ]),
    );
  });

  // R-NFR-9: nothing that bills by the hour or month at zero traffic.
  it('holds no resource with a standing charge', () => {
    const standing = resources.filter(
      ([, r]) =>
        /^AWS::(EC2|RDS|ElastiCache|ElasticLoadBalancingV2)::/.test(r.Type) ||
        'ProvisionedConcurrencyConfig' in (r.Properties ?? {}) ||
        'VpcConfig' in (r.Properties ?? {}),
    );
    expect(standing.map(([id]) => id)).toEqual([]);
  });

  // R-NFR-4: recovery is off by default, so the template turns it on, at the service's maximum.
  it('keeps one database, recoverable to any point of the last 35 days', () => {
    const clusters = resources.filter(([, r]) => r.Type === 'AWS::DSQL::Cluster');
    expect(clusters).toHaveLength(1);
    const [, cluster] = clusters[0];
    expect(cluster.Properties?.RecoveryPeriodInDays).toBe(35);
    expect(cluster.Properties?.DeletionProtectionEnabled).toBe(true);
    expect(cluster.DeletionPolicy).toBe('Retain');
    expect(cluster.UpdateReplacePolicy).toBe('Retain');
  });

  // Of these, the username settings and the required attribute can never be changed on a live pool.
  it('keeps one user pool: an address is one account, and only the relay opens it', () => {
    const pools = resources.filter(([, r]) => r.Type === 'AWS::Cognito::UserPool');
    expect(pools).toHaveLength(1);
    const [, pool] = pools[0];
    expect(pool.Properties).toMatchObject({
      UsernameAttributes: ['email'],
      UsernameConfiguration: { CaseSensitive: false },
      Schema: [{ Name: 'email', Required: true }],
      UserPoolTier: 'ESSENTIALS',
      DeletionProtection: 'ACTIVE',
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      WebAuthnUserVerification: 'required',
      EmailConfiguration: { EmailSendingAccount: 'DEVELOPER' },
    });
    expect(pool.DeletionPolicy).toBe('Retain');
    expect(pool.UpdateReplacePolicy).toBe('Retain');

    const clients = resources.filter(([, r]) => r.Type === 'AWS::Cognito::UserPoolClient');
    expect(clients.map(([, c]) => c.Properties)).toEqual([
      expect.objectContaining({
        GenerateSecret: true,
        ExplicitAuthFlows: ['ALLOW_USER_AUTH'],
        // NIST SP 800-63B-4 §3.1.3.2: an emailed code lives ten minutes at most.
        AuthSessionValidity: 10,
        PreventUserExistenceErrors: 'ENABLED',
      }),
    ]);
  });

  it('signs in with Google through the pool, its client secret in Secrets Manager alone', () => {
    const only = (type: string) => {
      const found = resources.filter(([, r]) => r.Type === type);
      expect(found, type).toHaveLength(1);
      return { id: found[0][0], properties: found[0][1].Properties! };
    };
    const provider = only('AWS::Cognito::UserPoolIdentityProvider');
    const secret = '{{resolve:secretsmanager:renuix/${Environment}/google:SecretString:';
    expect(provider.properties).toMatchObject({
      ProviderName: 'Google',
      ProviderType: 'Google',
      ProviderDetails: {
        client_id: `${secret}client_id}}`,
        client_secret: `${secret}client_secret}}`,
        authorize_scopes: 'openid email',
      },
      // Unmapped, Google's word on the address never reaches the trigger.
      AttributeMapping: { email: 'email', email_verified: 'email_verified' },
    });
    expect(Object.keys(template.Parameters ?? {})).toEqual(['Environment', 'AuthCertificateArn']);

    expect(only('AWS::Cognito::UserPoolClient').properties).toMatchObject({
      // With COGNITO in it, the domain would serve a sign-in page of its own, past the relay.
      SupportedIdentityProviders: [provider.id],
      AllowedOAuthFlowsUserPoolClient: true,
      AllowedOAuthFlows: ['code'],
      // The last one lets a Google sign-in register a passkey.
      AllowedOAuthScopes: ['openid', 'email', 'aws.cognito.signin.user.admin'],
    });
    // `prompt=select_account` works on version 2 alone, which needs a style to work at all.
    expect(only('AWS::Cognito::UserPoolDomain').properties.ManagedLoginVersion).toBe(2);
    only('AWS::Cognito::ManagedLoginBranding');
  });

  // On any other port the browser comes back to another app's server, or to none.
  it("brings dev's Google sign-in back to the web app's dev server", () => {
    expect(template.Mappings.Hosts.dev.Callback).toBe(
      `http://localhost:${web.server?.port}/auth/callback`,
    );
  });

  // Without it Cognito makes a second account for a Google sign-in to a known address.
  it('asks the linking trigger before the pool makes a user', () => {
    const trigger = resources.find(([, r]) => r.Properties?.Handler === 'pre-signup.handler');
    expect(trigger?.[1].Properties?.Events).toEqual({
      PreSignUp: { Type: 'Cognito', Properties: { UserPool: 'UserPool', Trigger: 'PreSignUp' } },
    });
  });

  it('throttles the routes that send mail or open a challenge below the rest', () => {
    const [, api] = resources.find(([, r]) => r.Type === 'AWS::Serverless::HttpApi')!;
    const settings = api.Properties?.RouteSettings as Record<string, object>;
    for (const route of ['POST /auth/code/start', 'POST /auth/passkey/start']) {
      expect(settings[route]).toEqual({ ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 });
    }
  });

  it('caps the retention of every log group', () => {
    const groups = resources.filter(([, r]) => r.Type === 'AWS::Logs::LogGroup');
    expect(groups.length).toBeGreaterThan(0);
    for (const [, g] of groups) expect(g.Properties?.RetentionInDays).toBeTypeOf('number');
  });

  // The repo is public: the account comes from the deploy, never from the file.
  it('names no account ID or hard-coded region', () => {
    expect(source).not.toMatch(/\b\d{12}\b/);
    expect(source).not.toMatch(/\b(eu|us|ap|sa|ca|me|af)-[a-z]+-\d\b/);
  });
});
