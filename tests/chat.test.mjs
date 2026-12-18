import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readChat } from '../extension/chat.mjs';

test('keeps live public messages until acknowledged and ignores existing and private messages', () => {
  globalThis.location = new URL('https://app.roll20.net/editor/');
  const records = [];
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
    takeRecords() { return records.splice(0); }
  };
  const message = (text, privateMessage = false) => ({
    nodeType: 1,
    matches: selector => selector === '.message' || (privateMessage && selector.includes('.whisper')),
    closest: () => null,
    getAttribute: () => null,
    querySelector: selector => selector === '.by' ? { textContent: 'Raven:' } : null,
    cloneNode: () => ({ textContent: text, querySelectorAll: () => [] }),
  });
  const old = message('old');
  globalThis.document = { querySelector: () => ({ isConnected:true, querySelectorAll: () => [old] }) };
  const started = new Date().toISOString();
  assert.deepEqual(readChat('start', started, []), { ready: true, messages: [] });
  records.push({ addedNodes: [old, message('hello'), message('secret', true)] });
  const result = readChat('poll', started, []);
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, 'hello');
  assert.equal(result.messages[0].speaker, 'Raven');
  assert.deepEqual(readChat('poll', started, []).messages, result.messages);
  assert.deepEqual(readChat('poll', started, [result.messages[0].id]).messages, []);
  assert.equal(readChat('stop', started, []).ready, false);
  delete globalThis.document;
});
