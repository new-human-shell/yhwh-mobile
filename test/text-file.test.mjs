import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTextFile, encodeTextFile, isPdfBytes } from '../src/text-file.ts';

test('file contents open as text without a filename or MIME type', () => {
  const examples = [
    '',
    'all:\n\t@echo hello\n',
    '\\documentclass{article}\n\\begin{document}Hello\\end{document}\n',
    '#!/bin/sh\nprintf "%s\\n" hello\n',
    '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
  ];
  for (const content of examples) {
    assert.deepEqual(decodeTextFile(new TextEncoder().encode(content)), { content, encoding: 'utf-8' });
  }
});

test('save preserves encoding, byte-order mark, tabs and line endings', () => {
  const original = '\tשלום 𝄞\r\n';
  for (const encoding of ['utf-8', 'utf-8-bom', 'utf-16le', 'utf-16be', 'utf-32le', 'utf-32be']) {
    const bytes = encodeTextFile(original, encoding);
    const text = decodeTextFile(bytes);
    assert.deepEqual(text, { content: original, encoding });
    assert.deepEqual(encodeTextFile(text.content, text.encoding), bytes);
  }
  assert.deepEqual(encodeTextFile('A', 'utf-16le'), Uint8Array.of(0xff, 0xfe, 0x41, 0));
  assert.deepEqual(encodeTextFile('A', 'utf-16be'), Uint8Array.of(0xfe, 0xff, 0, 0x41));
  assert.deepEqual(encodeTextFile('A', 'utf-32le'), Uint8Array.of(0xff, 0xfe, 0, 0, 0x41, 0, 0, 0));
});

test('unmarked UTF-16 with a clear byte pattern stays unmarked on save', () => {
  for (const encoding of ['utf-16le-no-bom', 'utf-16be-no-bom']) {
    const content = 'all:\n\t@echo hello\n';
    const bytes = encodeTextFile(content, encoding);
    assert.deepEqual(decodeTextFile(bytes), { content, encoding });
  }
});

test('invalid Unicode, binary data, and printable PDFs stay out of the editor', () => {
  assert.equal(decodeTextFile(Uint8Array.of(0xc3, 0x28)), null);
  assert.equal(decodeTextFile(Uint8Array.of(0xff, 0xfe, 0x41)), null);
  assert.equal(decodeTextFile(Uint8Array.of(0x41, 0, 0x42)), null);
  const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
  assert.equal(isPdfBytes(pdf), true);
  assert.equal(decodeTextFile(pdf), null);
});
