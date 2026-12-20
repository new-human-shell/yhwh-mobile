import test from 'node:test';
import assert from 'node:assert/strict';
import { barItems, defaultBar, moveShortcut } from '../src/bottom-bar.ts';

test('old preferences use defaults, Settings stays separate and an empty bar is valid', () => {
  assert.deepEqual(barItems(undefined), ['Browse', 'Places', 'Recent', 'new']);
  assert.deepEqual(barItems(['settings', 'new', 'new', null, 'set', 'root', 'Places']), ['new', 'Places']);
  assert.deepEqual(barItems([]), []);
});

test('shortcut edits survive a round trip and leave defaults intact', () => {
  const added = [...defaultBar, 'search'];
  const changed = moveShortcut(added, 4, 0).filter(key => key !== 'Recent');
  assert.deepEqual(barItems(JSON.parse(JSON.stringify(changed))), ['search', 'Browse', 'Places', 'new']);
  assert.equal(moveShortcut(changed, 0, -1), changed);
  assert.equal(moveShortcut(changed, 7, 2), changed);
  assert.deepEqual(added, ['Browse', 'Places', 'Recent', 'new', 'search']);
});
