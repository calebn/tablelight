// This function is serialized by chrome.scripting.executeScript. Keep it self-contained.
export function readChat(action, started, ack = []) {
  if (location.origin !== 'https://app.roll20.net' || !/^\/editor(\/|$)/.test(location.pathname)) return;
  const key = '__tablelightChat';
  let state = globalThis[key];
  if (state && state.started !== started && action === 'stop') return {ready:false,messages:[]};
  if (action === 'stop') {
    if (!state) return { ready: false, messages: [] };
    state.consume(state.observer.takeRecords());
    state.observer.disconnect();
    for (const id of ack) state.pending.delete(id);
    const messages = [...state.pending.values()];
    if (!messages.length) delete globalThis[key];
    return { ready: false, messages };
  }
  let previous;
  if (state && (state.started !== started || !state.content.isConnected)) {
    if (state.started === started) {
      state.consume(state.observer.takeRecords());
      previous = state;
    }
    state.observer.disconnect();
    delete globalThis[key];
    state = null;
  }
  if (!state) {
    const content = document.querySelector('#textchat .content');
    if (!content) {
      if (previous) globalThis[key] = previous;
      return { ready:false, messages:previous ? [...previous.pending.values()] : [] };
    }
    state = { started, content, seen: new WeakSet(), pending: previous?.pending || new Map(), observer: null };
    state.ids = previous?.ids || new Set();
    const startMs = Date.parse(started);
    // Roll20 push IDs encode creation time in their first eight base-64 digits.
    const alphabet = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
    const captureTime = id => {
      if (!id || !/^[-_a-zA-Z0-9]{20}$/.test(id)) return;
      let time = 0;
      for (const digit of id.slice(0, 8)) time = time * 64 + alphabet.indexOf(digit);
      if (time >= startMs && time <= Date.now()) return time;
    };
    const capture = node => {
      if (node.nodeType !== 1) return;
      const messages = node.matches('.message') ? [node] : [...node.querySelectorAll('.message')];
      for (const message of messages) {
        if (state.seen.has(message)) continue;
        state.seen.add(message);
        const id = message.getAttribute('data-messageid');
        if (state.ids.has(id)) continue;
        const time = captureTime(id);
        if (time === undefined) continue;
        state.ids.add(id);
        if (message.matches('.whisper, .gmroll, .private, [hidden], [aria-hidden="true"]') || message.querySelector('.whisper, .gmroll, .private') || message.closest('.whisper, .gmroll, .private, [hidden], [aria-hidden="true"]')) continue;
        if (typeof getComputedStyle === 'function') {
          const style = getComputedStyle(message);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
        }
        const speaker = message.querySelector('.by')?.textContent?.trim().replace(/:\s*$/, '') || '';
        const displayTime = message.querySelector('.tstamp, .timestamp')?.textContent?.trim() || '';
        const body = message.querySelector('.content') || message;
        const clone = body.cloneNode(true);
        for (const part of clone.querySelectorAll('.by, .tstamp, .timestamp, script, style, [hidden], [aria-hidden=true], .hidden, .sr-only')) part.remove();
        const text = clone.textContent?.trim() || '';
        if (!text) continue;
        state.pending.set(id, { id, at: new Date(time).toISOString(), ms: time - startMs, speaker, text, displayTime });
      }
    };
    for (const node of content.querySelectorAll('.message[data-messageid]')) capture(node);
    state.consume = records => {
      for (const record of records) {
        for (const node of record.addedNodes) capture(node);
      }
    };
    state.observer = new MutationObserver(state.consume);
    state.observer.observe(content, { childList: true, subtree: true });
    globalThis[key] = state;
  }
  state.consume(state.observer.takeRecords());
  for (const id of ack) state.pending.delete(id);
  return { ready: true, messages: [...state.pending.values()] };
}
