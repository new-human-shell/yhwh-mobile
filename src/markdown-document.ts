import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false, typographer: false });
export type MarkdownToken = ReturnType<typeof markdown.parse>[number];

markdown.inline.ruler.before('image', 'wiki_image', (state, silent) => {
  if (!state.src.startsWith('![[', state.pos)) return false;
  const match = /^!\[\[([^\]\r\n]+)\]\]/.exec(state.src.slice(state.pos, state.posMax));
  if (!match) return false;
  const [target, label] = match[1].split('|', 2);
  if (!target.trim()) return false;
  if (!silent) {
    const token = state.push('wiki_image', '', 0);
    token.attrSet('src', target.trim());
    token.content = label?.trim() || target.trim();
  }
  state.pos += match[0].length;
  return true;
});

export type MarkdownBlock = {
  from: number;
  to: number;
  type: 'text' | 'code' | 'rule' | 'table' | 'empty';
  heading: number;
  quoteDepth: number;
  indent: number;
  prefix: string;
  tokens: MarkdownToken[];
  text: string;
  cells?: MarkdownToken[][][];
};

export function markdownBlocks(source: string): MarkdownBlock[] {
  const starts = [0];
  const ends: number[] = [];
  for (const newline of source.matchAll(/\r\n|\r|\n/g)) {
    ends.push(newline.index);
    starts.push(newline.index + newline[0].length);
  }
  ends.push(source.length);
  const blocks: MarkdownBlock[] = [];
  const lists: { ordered: boolean; next: number }[] = [];
  let heading = 0;
  let headingRange: MarkdownToken['map'] = null;
  let quoteDepth = 0;
  let prefix = '';
  let table: MarkdownBlock | undefined;

  function add(token: MarkdownToken, type: MarkdownBlock['type'], range = token.map) {
    if (!range) return;
    const [first, end] = range;
    blocks.push({
      from: starts[first], to: ends[end - 1], type, heading, quoteDepth, indent: lists.length,
      prefix, tokens: token.children ?? [], text: token.content,
    });
    prefix = '';
  }

  for (const token of markdown.parse(source, {})) {
    switch (token.type) {
      case 'bullet_list_open':
      case 'ordered_list_open':
        lists.push({ ordered: token.type === 'ordered_list_open', next: Number(token.attrGet('start') ?? 1) });
        break;
      case 'bullet_list_close':
      case 'ordered_list_close':
        lists.pop();
        break;
      case 'list_item_open': {
        const list = lists.at(-1);
        prefix = list?.ordered ? list.next++ + '. ' : '•  ';
        break;
      }
      case 'list_item_close':
        prefix = '';
        break;
      case 'blockquote_open':
        quoteDepth++;
        break;
      case 'blockquote_close':
        quoteDepth--;
        break;
      case 'heading_open':
        heading = Number(token.tag[1]);
        headingRange = token.map;
        break;
      case 'heading_close':
        heading = 0;
        headingRange = null;
        break;
      case 'inline':
        if (table) table.cells?.at(-1)?.push(token.children ?? []);
        else add(token, 'text', headingRange ?? token.map);
        break;
      case 'table_open':
        add(token, 'table');
        table = blocks.at(-1);
        if (table) table.cells = [];
        break;
      case 'tr_open':
        table?.cells?.push([]);
        break;
      case 'table_close':
        table = undefined;
        break;
      case 'fence':
      case 'code_block':
        add(token, 'code');
        break;
      case 'hr':
        add(token, 'rule');
        break;
    }
  }

  // Blank lines remain editable in place without affecting Reading's spacing.
  const blanks: MarkdownBlock[] = [];
  let blockIndex = 0;
  for (let line = 0; line < starts.length; line++) {
    while (blocks[blockIndex] && blocks[blockIndex].to < starts[line]) blockIndex++;
    const block = blocks[blockIndex];
    if ((!block || block.from > starts[line]) && !source.slice(starts[line], ends[line]).trim()) {
      blanks.push({
        from: starts[line], to: ends[line], type: 'empty', heading: 0,
        quoteDepth: 0, indent: 0, prefix: '', tokens: [], text: '',
      });
    }
  }
  return blocks.concat(blanks).sort((left, right) => left.from - right.from);
}
