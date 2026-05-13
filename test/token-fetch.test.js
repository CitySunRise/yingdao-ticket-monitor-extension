import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPartnerTab,
  normalizeFetchedToken,
  extractAccessTokenResult,
  extractFetchedToken,
} from '../src/token-fetch.js';

test('getPartnerTab returns the first partner.yingdao.com tab', () => {
  const tab = getPartnerTab([
    { id: 1, url: 'https://example.com/' },
    { id: 2, url: 'https://partner.yingdao.com/devpilot/home' },
  ]);

  assert.equal(tab.id, 2);
});

test('normalizeFetchedToken trims and accepts a non-empty access token', () => {
  assert.equal(normalizeFetchedToken('  abc-token  '), 'abc-token');
});

test('getPartnerTab returns null when no partner tab is open', () => {
  assert.equal(getPartnerTab([{ id: 1, url: 'https://example.com/' }]), null);
});

test('normalizeFetchedToken returns null for an empty value', () => {
  assert.equal(normalizeFetchedToken('   '), null);
  assert.equal(normalizeFetchedToken(null), null);
});

test('extractAccessTokenResult reads token fields from an injected object result', () => {
  assert.equal(
    extractAccessTokenResult([{ result: { accessToken: 'abc-token' } }]),
    'abc-token',
  );
  assert.equal(
    extractAccessTokenResult([{ result: { ACCESS_TOKEN: 'upper-token' } }]),
    'upper-token',
  );
});

test('extractFetchedToken normalizes the first injected token result', () => {
  assert.equal(
    extractFetchedToken([{ result: '  abc-token  ' }]),
    'abc-token',
  );
});

test('extractFetchedToken returns null when injected results do not contain a usable token', () => {
  assert.equal(extractFetchedToken([]), null);
  assert.equal(extractFetchedToken([{ result: '   ' }]), null);
});
