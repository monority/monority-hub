import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertSafePublicUrl,
  createPinnedLookup,
  extractApexDomain,
  isPrivateOrReservedIp,
  normalizeDomainInput,
} from '../server/networkGuard.ts';

describe('server/networkGuard — IPv4 & IPv6 filtering', () => {
  it('blocks private, loopback, link-local, CGNAT, and multicast IPv4 addresses', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '192.0.0.1',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it('allows public IPv4 addresses', () => {
    const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '100.63.255.254', '172.32.0.1'];
    for (const ip of allowed) {
      assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
    }
  });

  it('blocks loopback, expanded, IPv4-mapped, IPv4-translated, NAT64, ULA, and link-local IPv6', () => {
    const blocked = [
      '::',
      '::1',
      '0:0:0:0:0:0:0:1',
      '0000:0000:0000:0000:0000:0000:0000:0001',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:0:10.0.0.1',
      '64:ff9b::127.0.0.1',
      '64:ff9b::a9fe:a9fe',
      '100::1',
      '2001:db8::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'ff02::1',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected IPv6 ${ip} to be blocked`);
    }
  });

  it('allows public global unicast IPv6 and public IPv4-mapped addresses', () => {
    const allowed = ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:1.1.1.1'];
    for (const ip of allowed) {
      assert.equal(isPrivateOrReservedIp(ip), false, `Expected IPv6 ${ip} to be allowed`);
    }
  });
});

describe('server/networkGuard — URL & domain validation', () => {
  it('normalizes valid domains and rejects local/invalid hostnames', () => {
    assert.equal(normalizeDomainInput('https://Sub.Monority.Dev/path'), 'sub.monority.dev');
    assert.equal(normalizeDomainInput('monority.dev.'), 'monority.dev');
    assert.equal(normalizeDomainInput('localhost'), null);
    assert.equal(normalizeDomainInput('router.local'), null);
    assert.equal(normalizeDomainInput('api.internal'), null);
    assert.equal(normalizeDomainInput('not a domain'), null);
  });

  it('extracts apex domain including multi-part public suffixes', () => {
    assert.equal(extractApexDomain('mory.monority.dev'), 'monority.dev');
    assert.equal(extractApexDomain('app.service.co.uk'), 'service.co.uk');
  });

  it('rejects non-HTTP schemes, embedded credentials, localhost, and private IPs', async () => {
    await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'));
    await assert.rejects(() => assertSafePublicUrl('ftp://example.com'));
    await assert.rejects(() => assertSafePublicUrl('https://user:pass@example.com'));
    await assert.rejects(() => assertSafePublicUrl('http://localhost:3000'));
    await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1:8080'));
    await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'));
    await assert.rejects(() => assertSafePublicUrl('http://[::1]:3000/'));
    await assert.rejects(() => assertSafePublicUrl('http://[::ffff:7f00:1]/'));
  });

  it('accepts direct public IP URLs without external DNS', async () => {
    const res = await assertSafePublicUrl('https://1.1.1.1/dns-query');
    assert.deepEqual(res.addresses, ['1.1.1.1']);
    assert.equal(res.url.hostname, '1.1.1.1');
  });
});

describe('server/networkGuard — createPinnedLookup', () => {
  it('returns only pre-validated IP addresses for single and { all: true } lookups', () => {
    const lookup = createPinnedLookup(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']);

    let singleAddr = '';
    let singleFamily = 0;
    lookup('attacker-rebinding.example', {}, (err, addr, fam) => {
      assert.equal(err, null);
      singleAddr = addr as string;
      singleFamily = fam ?? 0;
    });
    assert.equal(singleAddr, '93.184.216.34');
    assert.equal(singleFamily, 4);

    let allEntries: Array<{ address: string; family: number }> = [];
    lookup('attacker-rebinding.example', { all: true }, (err, list) => {
      assert.equal(err, null);
      allEntries = list as Array<{ address: string; family: number }>;
    });
    assert.deepEqual(allEntries, [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);

    let ipv6Only = '';
    lookup('attacker-rebinding.example', { family: 6 }, (err, addr, fam) => {
      assert.equal(err, null);
      ipv6Only = addr as string;
      assert.equal(fam, 6);
    });
    assert.equal(ipv6Only, '2606:2800:220:1:248:1893:25c8:1946');
  });
});
