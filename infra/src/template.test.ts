import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import vite from '../../apps/web/vite.config.ts';

type Resource = {
  Type: string;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
  Properties?: Record<string, unknown>;
};
type Template = {
  Parameters?: Record<string, unknown>;
  Mappings: { Hosts: Record<string, { Web: string; Auth: string; Callbacks: string[] }> };
  Resources: Record<string, Resource>;
  Outputs?: Record<string, unknown>;
};

// CloudFormation's short tags (!Ref, !Sub) are unknown to `yaml`: they warn, not error, and
// resolve to their plain scalar, which is all these assertions read.
const source = readFileSync(new URL('../template.yaml', import.meta.url), 'utf8');
const doc = parseDocument(source);
const template = doc.toJS() as Template;
const resources = Object.entries(template?.Resources ?? {});

/** The one resource of a type. */
const only = (type: string) => {
  const found = resources.filter(([, r]) => r.Type === type);
  expect(found, type).toHaveLength(1);
  return { id: found[0][0], properties: found[0][1].Properties! };
};

type Event = { Type?: string; Properties?: { ApiId?: string; Method?: string; Path?: string } };

/** Every route a function has on the API, as "GET /health". SAM gives one without an `ApiId` another. */
const apis = resources.filter(([, r]) => r.Type === 'AWS::Serverless::HttpApi').map(([id]) => id);
const routes = resources
  .filter(([, r]) => r.Type === 'AWS::Serverless::Function')
  .flatMap(([, r]) => Object.values((r.Properties?.Events ?? {}) as Record<string, Event>))
  .filter((e) => e.Type === 'HttpApi' && apis.includes(e.Properties?.ApiId ?? ''))
  .map((e) => `${e.Properties?.Method} ${e.Properties?.Path}`);

type Behavior = {
  PathPattern?: string;
  TargetOriginId: string;
  CachePolicyId: string;
  OriginRequestPolicyId?: string;
  AllowedMethods?: string[];
  ViewerProtocolPolicy: string;
  ResponseHeadersPolicyId?: string;
  FunctionAssociations?: object[];
};
type Distribution = {
  Aliases: string[];
  Origins: { Id: string; DomainName: string }[];
  DefaultCacheBehavior: Behavior;
  CacheBehaviors: Behavior[];
  ViewerCertificate: Record<string, string>;
};
const web = () =>
  only('AWS::CloudFront::Distribution').properties.DistributionConfig as Distribution;
/** The behaviour CloudFront picks for a path: the first pattern that fits, else the default. */
const behaviorOf = (path: string) =>
  web().CacheBehaviors.find(({ PathPattern }) =>
    new RegExp(`^${PathPattern!.replaceAll('*', '.*')}$`).test(path),
  ) ?? web().DefaultCacheBehavior;

/** What the page's function answers in an environment: the request it passes on, or a refusal. */
const ask = (uri: string, environment: string, hash = '', authorization?: string) => {
  const code = String(only('AWS::CloudFront::Function').properties.FunctionCode)
    .replaceAll('${Environment}', environment)
    .replaceAll('${WebPasswordHash}', hash);
  const headers = authorization === undefined ? {} : { authorization: { value: authorization } };
  return JSON.parse(
    runInNewContext(`${code}; JSON.stringify(handler({ request: { uri, headers } }))`, {
      uri,
      headers,
      require: createRequire(import.meta.url),
    }),
  );
};

describe('the dev stack template', () => {
  // An empty or unparsed file passes every absence assertion below.
  it('parses, and declares an HTTP API', () => {
    expect(doc.errors).toEqual([]);
    expect(resources.some(([, r]) => r.Type === 'AWS::Serverless::HttpApi')).toBe(true);
  });

  it('routes the health check, the sign-in, the writes and the reads to a function on that API', () => {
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

  // R-NFR-9: nothing that bills by the hour or month at zero traffic. A type new to the stack is
  // checked against its price list, then added.
  it('holds no resource with a standing charge', () => {
    const billedByUse = [
      'AWS::CloudFront::Distribution',
      'AWS::CloudFront::Function',
      'AWS::CloudFront::OriginAccessControl',
      'AWS::CloudFront::ResponseHeadersPolicy',
      'AWS::Cognito::ManagedLoginBranding',
      'AWS::Cognito::UserPool',
      'AWS::Cognito::UserPoolClient',
      'AWS::Cognito::UserPoolDomain',
      'AWS::Cognito::UserPoolIdentityProvider',
      'AWS::DSQL::Cluster',
      'AWS::IAM::Policy',
      'AWS::Logs::LogGroup',
      'AWS::S3::Bucket',
      'AWS::S3::BucketPolicy',
      'AWS::Serverless::Function',
      'AWS::Serverless::HttpApi',
    ];
    const standing = resources.filter(
      ([, r]) =>
        !billedByUse.includes(r.Type) ||
        'ProvisionedConcurrencyConfig' in (r.Properties ?? {}) ||
        'VpcConfig' in (r.Properties ?? {}),
    );
    expect(standing.map(([id]) => id)).toEqual([]);
    // An address of its own for the certificate, and a firewall, each cost by the month.
    expect(web().ViewerCertificate.SslSupportMethod).toBe('sni-only');
    expect(web()).not.toHaveProperty('WebACLId');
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
    expect(Object.keys(template.Parameters ?? {})).toEqual([
      'Environment',
      'AuthCertificateArn',
      'WebCertificateArn',
      'WebPasswordHash',
    ]);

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

  // A passkey answers only its domain, and a session cookie only the host that set it (R-AUTH-2).
  it('puts the page on the passkey domain, which on dev never changes', () => {
    const host = ['Hosts', 'Environment', 'Web'];
    expect(web().Aliases).toEqual([host]);
    expect(only('AWS::Cognito::UserPool').properties.WebAuthnRelyingPartyID).toEqual(host);
    expect(template.Mappings.Hosts.dev.Web).toBe('dev.renuix.com');
  });

  // On any other port the browser comes back to another app's server, or to none.
  it('brings a Google sign-in back to the deployed page, and on dev to the dev server too', () => {
    const { dev, prod } = template.Mappings.Hosts;
    expect(dev.Callbacks).toEqual([
      `https://${dev.Web}/sign-in/google`,
      `http://localhost:${vite.server?.port}/sign-in/google`,
    ]);
    expect(prod.Callbacks).toEqual([`https://${prod.Web}/sign-in/google`]);
    // Cognito's list and the relay's are one.
    const callbacks = ['Hosts', 'Environment', 'Callbacks'];
    expect(only('AWS::Cognito::UserPoolClient').properties.CallbackURLs).toEqual(callbacks);
    const relay = resources.find(([, r]) => r.Properties?.Handler === 'auth.handler');
    expect(relay?.[1].Properties?.Environment).toMatchObject({
      Variables: { AUTH_CALLBACKS: [',', callbacks] },
    });
  });

  it("sends every route of the API to it from the page's host, and never caches an answer", () => {
    const api = web().Origins.find((o) => o.DomainName.startsWith('${Api}.execute-api.'));
    expect(api).toBeDefined();
    // The health check is the deploy's, which asks the API itself.
    const paths = routes.filter((r) => r !== 'GET /health').map((r) => r.split(' ')[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(behaviorOf(path), path).toMatchObject({
        TargetOriginId: api!.Id,
        // AWS's CachingDisabled, and AllViewerExceptHostHeader: cookies and `Origin` pass.
        CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
        OriginRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac',
        AllowedMethods: expect.arrayContaining(['GET', 'POST']),
        ViewerProtocolPolicy: 'https-only',
      });
    }
    // An error page holds for every path, so it would stand in for the API's own errors.
    expect(web()).not.toHaveProperty('CustomErrorResponses');
  });

  it('serves the page at every address inside the app, the return from Google included', () => {
    const returns = template.Mappings.Hosts.dev.Callbacks.map((url) => new URL(url).pathname);
    for (const path of ['/', '/rooms/abc', ...returns]) {
      expect(behaviorOf(path), path).toBe(web().DefaultCacheBehavior);
    }
    const page = only('AWS::CloudFront::Function');
    expect(web().DefaultCacheBehavior.FunctionAssociations).toEqual([
      { EventType: 'viewer-request', FunctionARN: `${page.id}.FunctionARN` },
    ]);
    for (const path of ['/', '/rooms/abc', '/rooms/abc/', ...returns]) {
      expect(ask(path, 'prod').uri, path).toBe('/index.html');
    }
    for (const file of ['/favicon.svg', '/assets/index-Te8aS4QS.js'])
      expect(ask(file, 'prod').uri).toBe(file);
  });

  it('asks for the password at every address of the page on dev, and never on production', () => {
    const right = `Basic ${btoa('someone:a password')}`;
    const hash = createHash('sha256').update(right).digest('hex');
    for (const path of ['/', '/rooms/abc', '/index.html', '/assets/index-Te8aS4QS.js']) {
      for (const sent of [undefined, '', 'Basic', hash, `Basic ${btoa('someone:another')}`]) {
        expect(ask(path, 'dev', hash, sent), `${path} ${sent}`).toEqual({
          statusCode: 401,
          statusDescription: 'Unauthorized',
          headers: { 'www-authenticate': { value: 'Basic realm="Renuix dev"' } },
        });
      }
      expect(ask(path, 'dev', hash, right), path).toHaveProperty('uri');
      expect(ask(path, 'prod', hash), path).toHaveProperty('uri');
    }
    // `ask` fills the values in itself, so it cannot see whether CloudFormation would.
    const { id } = only('AWS::CloudFront::Function');
    const code = doc.getIn(['Resources', id, 'Properties', 'FunctionCode'], true);
    expect(code).toHaveProperty('tag', '!Sub');
    expect(template.Parameters?.WebPasswordHash).toHaveProperty('NoEcho', true);
    // A stack created without the hash shuts everyone out.
    for (const sent of [undefined, '', right]) {
      expect(ask('/', 'dev', '', sent)).toHaveProperty('statusCode', 401);
    }
  });

  // R-NFR-5. The one exception is for styles: Radix's dialog writes one to hold the page still.
  it('sends the page with a policy that allows its own origin, and builds nothing that needs more', () => {
    const headers = only('AWS::CloudFront::ResponseHeadersPolicy');
    expect(web().DefaultCacheBehavior.ResponseHeadersPolicyId).toBe(headers.id);
    const config = headers.properties.ResponseHeadersPolicyConfig as {
      SecurityHeadersConfig: { ContentSecurityPolicy: { ContentSecurityPolicy: string } };
    };
    const policy = config.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy;
    expect(policy.trim().split(/;\s*/)).toEqual([
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self'",
      "font-src 'self'",
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ]);
    // Vite writes a small font or image into the CSS as `data:`, which the policy refuses.
    expect(vite.build?.assetsInlineLimit).toBe(0);
  });

  it('keeps the bucket private, read by this distribution alone', () => {
    const bucket = only('AWS::S3::Bucket');
    expect(bucket.properties.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    });
    const { Statement } = only('AWS::S3::BucketPolicy').properties.PolicyDocument as {
      Statement: object[];
    };
    const { id } = only('AWS::CloudFront::Distribution');
    expect(Statement).toEqual([
      {
        Effect: 'Allow',
        Principal: { Service: 'cloudfront.amazonaws.com' },
        Action: 's3:GetObject',
        Resource: `\${${bucket.id}.Arn}/*`,
        Condition: {
          StringEquals: {
            'AWS:SourceArn': `arn:\${AWS::Partition}:cloudfront::\${AWS::AccountId}:distribution/\${${id}}`,
          },
        },
      },
    ]);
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
