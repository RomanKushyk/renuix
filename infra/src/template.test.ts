import { readFileSync } from 'node:fs';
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
  Conditions?: Record<string, unknown>;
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

const pageCode = () => String(only('AWS::CloudFront::Function').properties.FunctionCode);

/** What the page's function answers: the request it passes on, or an answer of its own. */
const ask = (uri: string, authorization?: string) => {
  const headers = authorization === undefined ? {} : { authorization: { value: authorization } };
  return JSON.parse(
    runInNewContext(`${pageCode()}; JSON.stringify(handler({ request: { uri, headers } }))`, {
      uri,
      headers,
    }),
  );
};

/** What an `!If` on IsDev at a path of the template comes to in an environment; `undefined` where the key is left out. */
const onEnvironment = (path: string[], environment: 'dev' | 'prod') => {
  expect(doc.getIn(path, true), path.join('.')).toHaveProperty('tag', '!If');
  const value = path.reduce<unknown>(
    (at, key) => (at as Record<string, unknown> | undefined)?.[key],
    template,
  );
  const [condition, onDev, otherwise] = value as [string, unknown, unknown];
  expect(condition).toBe('IsDev');
  const picked = environment === 'dev' ? onDev : otherwise;
  return picked === 'AWS::NoValue' ? undefined : picked;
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
      'AllowedEmails',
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
      expect(ask(path).uri, path).toBe('/index.html');
    }
    for (const file of ['/favicon.svg', '/assets/index-Te8aS4QS.js'])
      expect(ask(file).uri).toBe(file);
  });

  // Chrome drops a saved password once the API, on the same host, answers 401 without asking for one.
  it('opens the page to anyone, on dev as on production, and asks for no password', () => {
    expect(Object.keys(template.Parameters ?? {})).not.toContain('WebPasswordHash');
    expect(source).not.toContain('WebPasswordHash');
    // Its comments may say what it no longer does.
    const code = pageCode().replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    const gone = [
      'password',
      'authorization',
      'hash',
      'crypto',
      'environment',
      '401',
      'unauthorized',
    ];
    for (const word of gone) expect(code.toLowerCase(), word).not.toContain(word);
    // Nothing in it is filled in by the stack, so it is one function on both.
    expect(code).not.toContain('${');

    // Sent or not, a header changes nothing: the address is rewritten, and no answer is its own.
    for (const path of ['/', '/rooms/abc', '/index.html', '/assets/index-Te8aS4QS.js']) {
      const plain = ask(path);
      expect(plain, path).toHaveProperty('uri');
      for (const sent of [undefined, '', 'Basic', `Basic ${btoa('someone:a password')}`]) {
        const answer = ask(path, sent);
        expect(answer, `${path} ${sent}`).not.toHaveProperty('statusCode');
        expect(answer.uri, `${path} ${sent}`).toBe(plain.uri);
      }
    }
  });

  it('knows dev by its environment', () => {
    expect(template.Conditions?.IsDev).toEqual(['Environment', 'dev']);
    expect(doc.getIn(['Conditions', 'IsDev'], true)).toHaveProperty('tag', '!Equals');
  });

  // The addresses are personal data, so the console masks them.
  it('keeps the list of who may sign in on dev in a masked parameter, empty until it is set', () => {
    expect(template.Parameters?.AllowedEmails).toMatchObject({ NoEcho: true, Default: '' });
  });

  it.each(['auth.handler', 'pre-signup.handler'])(
    'gives the function of %s the list on dev, and none on production',
    (handler) => {
      const found = resources.find(([, r]) => r.Properties?.Handler === handler);
      expect(found, handler).toBeDefined();
      const path = ['Resources', found![0], 'Properties', 'Environment', 'Variables'];
      expect(onEnvironment([...path, 'ALLOWED_EMAILS'], 'dev')).toBe('AllowedEmails');
      expect(onEnvironment([...path, 'ALLOWED_EMAILS'], 'prod')).toBeUndefined();
    },
  );

  // So a search engine that finds the dev host does not list it.
  it('tells search engines to skip the page of dev, and says nothing of it on production', () => {
    const headers = only('AWS::CloudFront::ResponseHeadersPolicy');
    const path = [
      'Resources',
      headers.id,
      'Properties',
      'ResponseHeadersPolicyConfig',
      'CustomHeadersConfig',
    ];
    expect(onEnvironment(path, 'dev')).toEqual({
      Items: [{ Header: 'X-Robots-Tag', Value: 'noindex', Override: true }],
    });
    expect(onEnvironment(path, 'prod')).toBeUndefined();
    // The page and its files alike.
    for (const address of ['/', '/rooms/abc', '/index.html', '/assets/index-Te8aS4QS.js']) {
      expect(behaviorOf(address).ResponseHeadersPolicyId, address).toBe(headers.id);
    }
  });

  // R-NFR-5. Two exceptions: one for styles, since Radix's dialog writes one to hold the page still,
  // and one for the barcode reader, a WebAssembly file that a page may not compile without it.
  it('sends the page with a policy that allows its own origin, and builds nothing that needs more', () => {
    const headers = only('AWS::CloudFront::ResponseHeadersPolicy');
    expect(web().DefaultCacheBehavior.ResponseHeadersPolicyId).toBe(headers.id);
    const config = headers.properties.ResponseHeadersPolicyConfig as {
      SecurityHeadersConfig: { ContentSecurityPolicy: { ContentSecurityPolicy: string } };
    };
    const policy = config.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy;
    expect(policy.trim().split(/;\s*/)).toEqual([
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval'",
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
