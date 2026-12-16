import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesGlob } from '../src/glob.ts';

test('globs match entire basenames, case sensitively, without traversing folders', () => {
  assert.ok(matchesGlob('my notes.md', '*.md'));
  assert.ok(matchesGlob('notes.md', 'notes*.md'));
  assert.ok(matchesGlob('new file (1)+$.txt', 'new file (1)+$.txt'));
  assert.ok(!matchesGlob('notes.md.bak', '*.md'));
  assert.ok(!matchesGlob('notes.MD', '*.md'));
  assert.ok(!matchesGlob('dir/notes.md', '*.md'));
  assert.ok(!matchesGlob('dir/notes.md', 'dir/*.md'));
});

test('question marks and ranges count Unicode code points', () => {
  assert.ok(matchesGlob('📷.jpg', '?.jpg'));
  assert.ok(matchesGlob('📷.jpg', '[📶-📸].jpg'));
  assert.ok(!matchesGlob('ab.jpg', '?.jpg'));
  assert.ok(!matchesGlob('a.jpg', '??.jpg'));
});

test('sets, ranges and negation support literal brackets and dashes', () => {
  assert.ok(matchesGlob('IMG_3.png', 'IMG_[0-9].[pj]ng'));
  assert.ok(matchesGlob('IMG_x.png', 'IMG_[!0-9].png'));
  assert.ok(!matchesGlob('IMG_3.png', 'IMG_[^0-9].png'));
  assert.ok(matchesGlob(']', '[]a]'));
  assert.ok(matchesGlob('-', '[a-]'));
  assert.ok(matchesGlob('-', '[a\\-z]'));
  assert.ok(!matchesGlob('d', '[a\\-z]'));
  assert.ok(matchesGlob('[abc', '[abc'));
});

test('backslashes quote metacharacters and themselves', () => {
  assert.ok(matchesGlob('a*b?[c]', 'a\\*b\\?\\[c]'));
  assert.ok(!matchesGlob('axb', 'a\\*b'));
  assert.ok(matchesGlob('a\\b', 'a\\\\b'));
  assert.ok(matchesGlob('file*', '*\\*'));
});

test('hidden files require a literal leading dot', () => {
  for (const pattern of ['*', '*env', '?env', '[.]env', '*.env']) {
    assert.ok(!matchesGlob('.env', pattern), pattern);
  }
  assert.ok(matchesGlob('.env', '.*'));
  assert.ok(matchesGlob('.env', '\\.*'));
  assert.ok(matchesGlob('a.env', '*.env'));
});

test('multiple stars retry without exponential backtracking', () => {
  assert.ok(matchesGlob('abc-abc-def', '**a*b*c-def**'));
  assert.ok(!matchesGlob('a'.repeat(200), '*a'.repeat(100) + 'b'));
});
