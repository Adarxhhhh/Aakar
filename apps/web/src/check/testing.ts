/** A list of expected parts and two boards to hold up against it, for the check's tests. */
import { sketch } from '../serialize/testing.ts';
import type { ProblemChecks } from './checks.ts';

const expect = (id: string, label: string, aliases: string[], extra = {}) => ({
  id,
  label,
  aliases,
  hint: `Think about ${label}.`,
  ...extra,
});

export const LINKS: ProblemChecks = {
  requirements: [
    expect('shorten', 'making a short link', ['shorten', 'short link', 'create link']),
    expect('redirect', 'redirecting', ['redirect', 'follow link', 'open link']),
    expect('latency', 'a latency target', ['latency', 'fast redirect', 'response time'], {
      criterion: 'nonfunctional_quantified',
    }),
    expect('analytics', 'click counts', ['analytics', 'click count', 'statistics'], {
      criterion: 'clarification_and_scope',
    }),
  ],
  entities: [
    expect('link', 'a link', ['link', 'url', 'mapping']),
    expect('owner', 'who owns it', ['user', 'owner', 'creator']),
  ],
  api: [
    expect('create', 'creating', ['post /links', 'post /urls', 'create link']),
    expect('follow', 'following', ['get /', 'redirect', 'resolve']),
  ],
  components: [
    {
      id: 'lb',
      label: 'a load balancer',
      anyOf: ['load_balancer', 'api_gateway'],
      required: true,
      hint: 'Put one in front.',
    },
    {
      id: 'svc',
      label: 'a service',
      anyOf: ['service', 'monolith'],
      required: true,
      hint: 'Something must answer.',
    },
    {
      id: 'store',
      label: 'a store for the links',
      anyOf: ['db_sql', 'db_key_value'],
      required: true,
      hint: 'Keep them somewhere.',
    },
    { id: 'cache', label: 'a cache', anyOf: ['cache'], required: true, hint: 'Reads are far more common.' },
    { id: 'cdn', label: 'a CDN', anyOf: ['cdn'], required: false, hint: 'Closer to readers.' },
  ],
  flows: [
    {
      id: 'read',
      label: 'the redirect path',
      path: ['client_web', 'load_balancer', 'service', 'cache', 'db_sql|db_key_value'],
      hint: 'Follow one redirect.',
    },
  ],
  deepDives: [
    expect('ids', 'how keys are made', ['base62', 'key generation', 'unique id']),
    expect('hot', 'hot links', ['hot key', 'hot link', 'popular link']),
    expect('expiry', 'expiry', ['expiry', 'ttl', 'expire']),
  ],
  estimates: [{ id: 'reads', label: 'reads a second', quantity: 'qps' }],
};

export function goodBoard() {
  const s = sketch();
  const client = s.box(0, 0, 'Web client', { kind: 'client_web' });
  const lb = s.box(300, 0, 'Load balancer', { kind: 'load_balancer', replicas: 2 });
  const svc = s.box(600, 0, 'Link service', { kind: 'service', replicas: 3 });
  const cache = s.box(900, 0, 'Redis', { kind: 'cache', replicas: 2 });
  const db = s.box(1200, 0, 'Postgres links', { kind: 'db_sql', replicas: 2 });
  s.arrow(client, lb, { said: 'HTTPS' });
  s.arrow(lb, svc, { said: 'HTTP' });
  s.arrow(svc, cache, { said: 'get by key' });
  s.arrow(cache, db, { said: 'on a miss' });
  return s.board(
    {},
    {
      requirements: {
        functional: ['Shorten a long URL', 'Redirect a short link', 'Count clicks for statistics'],
        nonFunctional: [
          { text: 'Latency of a redirect', target: '50 ms at p99' },
          { text: 'Availability', target: '99.99%' },
        ],
        outOfScope: ['Editing links'],
        assumptions: ['100 reads per write'],
        clarifyingQs: [{ q: 'Do links expire?' }],
        estimates: {
          dau: 1000000,
          results: {
            avgReadQps: 1200,
            avgWriteQps: 12,
            peakReadQps: 3600,
            peakWriteQps: 36,
            storagePerDayBytes: 5e8,
            totalStorageBytes: 9e11,
            bandwidthBytesPerSec: 6e5,
          },
        },
      },
      core_entities: {
        entities: [
          { name: 'Link', description: 'A user owns many links', keyFields: ['id'] },
          { name: 'User', description: 'Has links' },
          { name: 'Click', description: 'One per redirect' },
        ],
      },
      api: {
        endpoints: [
          { method: 'POST', path: '/links', request: '{ url }', response: '{ key }' },
          { method: 'GET', path: '/{key}', response: '302 redirect' },
          { method: 'GET', path: '/links/{key}/statistics', response: '{ clicks }' },
        ],
        auth: 'Token',
        pagination: 'cursor',
      },
      data_flow: { steps: ['Client posts a URL', 'Service makes a key', 'Cache is filled on a miss'] },
      high_level_design: {
        decisions: [{ decision: 'Cache reads', reason: 'because reads outnumber writes' }],
      },
      deep_dives: {
        topics: [
          {
            title: 'Keys',
            notes: 'base62 key generation from a unique id, 7 characters',
            tradeoffs: 'counter instead of hashing, because no collisions',
          },
          {
            title: 'Hot links',
            notes: 'a hot key is kept in memory, ttl of 1 hour',
            tradeoffs: 'at the cost of staleness',
          },
          { title: 'Expiry', notes: 'expire old rows nightly', tradeoffs: 'rather than on read' },
        ],
        wrapUp: {
          failureModes: 'Retry with a timeout, failover to the replica',
          monitoring: 'Alert on error rate',
        },
      },
    },
  );
}

export function thinBoard() {
  const s = sketch();
  const a = s.box(0, 0, 'App');
  const b = s.box(300, 0, 'Server');
  s.arrow(a, b);
  return s.board(
    {},
    {
      requirements: {
        functional: ['Make links'],
        nonFunctional: [],
        outOfScope: [],
        assumptions: [],
        clarifyingQs: [],
      },
    },
  );
}
