import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';

type Resource = {
  Type: string;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
  Properties?: Record<string, unknown>;
};
type Template = { Resources: Record<string, Resource>; Outputs?: Record<string, unknown> };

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

  it('routes GET /health to a function on that API', () => {
    const apis = resources
      .filter(([, r]) => r.Type === 'AWS::Serverless::HttpApi')
      .map(([id]) => id);
    const routes = resources
      .filter(([, r]) => r.Type === 'AWS::Serverless::Function')
      .flatMap(([, r]) => Object.values((r.Properties?.Events ?? {}) as Record<string, Event>))
      .filter((e) => e.Type === 'HttpApi' && apis.includes(e.Properties?.ApiId ?? ''))
      .map((e) => `${e.Properties?.Method} ${e.Properties?.Path}`);
    expect(routes).toContain('GET /health');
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
