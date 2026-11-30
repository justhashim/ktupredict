import test from 'node:test';
import assert from 'node:assert/strict';
import { requestUrl } from '../src/lib/form.ts';

test('core branch prefill', () => {
  const u = new URL(requestUrl({ code: 'PCCST502', name: 'Design and Analysis of Algorithms', branches: ['Computer Science and Engineering'] }));
  assert.equal(u.origin + u.pathname, 'https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform');
  assert.equal(u.searchParams.get('usp'), 'pp_url');
  assert.equal(u.searchParams.get('entry.1317500550'), 'Computer Science and Engineering');
  assert.equal(u.searchParams.get('entry.1849867850'), 'PCCST502');
  assert.equal(u.searchParams.get('entry.231251397'), 'Design and Analysis of Algorithms');
});

test('non-core branch uses other option', () => {
  const u = new URL(requestUrl({ code: 'ITT201', name: 'X', branches: ['Information Technology'] }));
  assert.equal(u.searchParams.get('entry.1317500550'), '__other_option__');
  assert.equal(u.searchParams.get('entry.1317500550.other_option_response'), 'Information Technology');
});

test('EL is a site branch but uses the form’s Other option', () => {
  const u = new URL(requestUrl({ code: 'PCEOT503', name: 'Power Systems', branches: ['Electrical and Computer Engineering'] }));
  assert.equal(u.searchParams.get('entry.1317500550'), '__other_option__');
  assert.equal(u.searchParams.get('entry.1317500550.other_option_response'), 'Electrical and Computer Engineering');
  assert.equal(u.searchParams.get('entry.1849867850'), 'PCEOT503');
  assert.equal(u.searchParams.get('entry.231251397'), 'Power Systems');
});

test('no branch leaves branch empty', () => {
  const u = new URL(requestUrl({ code: 'PCEOT501', name: 'Microcontrollers', branches: [] }));
  assert.equal(u.searchParams.has('entry.1317500550'), false);
  assert.equal(u.searchParams.get('entry.1849867850'), 'PCEOT501');
});

test('values are URL-encoded, not injected', () => {
  const raw = requestUrl({ code: 'A&B=1', name: 'x#y z', branches: [] });
  assert.ok(!raw.includes('A&B=1'));
  assert.equal(new URL(raw).searchParams.get('entry.1849867850'), 'A&B=1');
  assert.equal(new URL(raw).searchParams.get('entry.231251397'), 'x#y z');
});
