import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSafeRemoteHttpUrl, isBlockedAddress } from '../src/services/safe-remote-url';

test('blocks private, local, metadata and non-http URL targets', async () => {
  const blocked = [
    'http://127.0.0.1/image.png',
    'http://10.0.0.1/image.png',
    'http://169.254.169.254/latest/meta-data',
    'http://192.168.1.1/image.png',
    'http://[::1]/image.png',
    'http://localhost/image.png',
    'file:///etc/passwd',
  ];
  for (const url of blocked) await assert.rejects(() => assertSafeRemoteHttpUrl(url), undefined, url);
});

test('blocks private and reserved address families directly', () => {
  for (const address of ['0.0.0.0', '100.64.0.1', '172.31.255.255', '198.18.0.1', '::1', 'fc00::1', 'fe80::1']) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress('8.8.8.8'), false);
  assert.equal(isBlockedAddress('2606:4700:4700::1111'), false);
});

test('allows a public literal over a standard HTTPS port', async () => {
  const parsed = await assertSafeRemoteHttpUrl('https://8.8.8.8/image.png');
  assert.equal(parsed.protocol, 'https:');
});
