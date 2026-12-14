import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownBlocks } from '../src/markdown-document.ts';

test('the three heading levels keep their own editable source ranges', () => {
  const source = '# One\r\n## Two\r\n### Three\r\n';
  const headings = markdownBlocks(source).filter(block => block.heading);
  assert.deepEqual(headings.map(block => block.heading), [1, 2, 3]);
  assert.deepEqual(headings.map(block => source.slice(block.from, block.to)), ['# One', '## Two', '### Three']);
  assert.deepEqual(headings.map(block => block.tokens[0].content), ['One', 'Two', 'Three']);
  assert.equal(markdownBlocks(source).at(-1).from, source.length);
});

test('the example embed stays literal in code and the screenshots are images in prose', () => {
  const source = `
1. When we do pictures using

\`\`\`
![[this-syntax]]
\`\`\`

---

![[include/20261213-todo-for-agents-01.jpg]]

The literal \`![[example.jpg]]\` and an ![ordinary image](other.png).

\\![[escaped.jpg]]
`;
  const blocks = markdownBlocks(source);
  assert.equal(blocks.find(block => block.type === 'code').text.trimEnd(), '![[this-syntax]]');
  assert.deepEqual(blocks.flatMap(block => block.tokens)
    .filter(token => token.type === 'image' || token.type === 'wiki_image')
    .map(token => token.attrGet('src')), ['include/20261213-todo-for-agents-01.jpg', 'other.png']);
});

test('a table has one source range and keeps its cells in Reading and Live Preview', () => {
  const source = '| A | B |\n| --- | --- |\n| x | y |';
  const table = markdownBlocks(source).find(block => block.type === 'table');
  assert.equal(source.slice(table.from, table.to), source);
  assert.deepEqual(table.cells.map(row => row.map(cell => cell[0].content)), [['A', 'B'], ['x', 'y']]);
});

test('a Setext heading exposes its underline along with the heading text', () => {
  const source = 'Title\n=======\n\nNext';
  const heading = markdownBlocks(source)[0];
  assert.equal(heading.heading, 1);
  assert.equal(source.slice(heading.from, heading.to), 'Title\n=======');
});
