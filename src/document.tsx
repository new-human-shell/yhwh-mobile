import { Image } from 'expo-image';
import { Save } from 'lucide-react-native';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, ReduceMotion, SlideInRight } from 'react-native-reanimated';
import { documentImageResolver, prepareDocumentImage, type ImageEnvironment, type ImageLocation } from './document-images';
import { isMarkdown, type Entry } from './files';
import { markdownBlocks, type MarkdownBlock, type MarkdownToken } from './markdown-document';
import type { TextEncoding } from './text-file';
import { colors, styles } from './ui';

export type Document = {
  entry: Entry;
  instance: number;
  mode: 'live' | 'read' | 'source';
  original: string;
  draft: string;
  encoding?: TextEncoding;
  pinned?: boolean;
  parked?: boolean;
  slide?: boolean;
};

type ResolveImage = ReturnType<typeof documentImageResolver>;
const createdDocumentEntrance = SlideInRight.duration(160)
  .easing(Easing.bezier(0.23, 1, 0.32, 1)).reduceMotion(ReduceMotion.System);

export function CreatedDocumentEntrance({ children }: { children: ReactNode }) {
  return <Animated.View entering={createdDocumentEntrance} style={doc.editor}>{children}</Animated.View>;
}

function Inline({ tokens }: { tokens: MarkdownToken[] }) {
  let bold = false;
  let italic = false;
  let link = false;
  return tokens.map((token, index) => {
    if (token.type.startsWith('strong_')) bold = token.type === 'strong_open';
    if (token.type.startsWith('em_')) italic = token.type === 'em_open';
    if (token.type.startsWith('link_')) link = token.type === 'link_open';
    if (token.type.endsWith('_open') || token.type.endsWith('_close')) return null;
    return <Text key={index} style={{
      fontWeight: bold ? '700' : undefined, fontStyle: italic ? 'italic' : undefined,
      color: token.type === 'code_inline' || link ? colors.lavender : undefined,
      fontFamily: token.type === 'code_inline' ? mono : undefined,
    }}>{token.type.endsWith('break') ? '\n' : token.content}</Text>;
  });
}

function EmbeddedImage({ token, resolve }: { token: MarkdownToken; resolve: ResolveImage }) {
  const src = String(token.attrGet('src') ?? '');
  const label = token.content || src;
  const [uri, setUri] = useState<string | null>();
  const [ratio, setRatio] = useState(1.6);
  useEffect(() => {
    let canceled = false;
    let release: (() => void) | undefined;
    setUri(undefined);
    setRatio(1.6);
    async function load() {
      if (token.type === 'image' && /^https?:\/\//i.test(src)) return src;
      let target = src;
      if (token.type === 'image') {
        try { target = decodeURIComponent(src); } catch { /* Keep a literal percent sign. */ }
      }
      const entry = await resolve(target);
      if (!entry || canceled) return null;
      const prepared = await prepareDocumentImage(entry);
      if (canceled) prepared.dispose();
      else release = prepared.dispose;
      return prepared.uri;
    }
    void load().then(value => { if (!canceled) setUri(value); }, () => { if (!canceled) setUri(null); });
    return () => { canceled = true; release?.(); };
  }, [resolve, src, token.type]);

  if (uri === null) return <Text style={doc.missing}>Image unavailable · {label}</Text>;
  return (
    <Image source={uri ? { uri } : undefined} contentFit="contain" accessibilityLabel={label} accessible
      style={[doc.image, { aspectRatio: ratio }]} onError={() => setUri(null)}
      onLoad={({ source }) => { if (source.width && source.height) setRatio(source.width / source.height); }} />
  );
}

const headingSizes = [0, 13, 9, 6, 4, 2, 0];
const headingColors = [colors.text, colors.gold, colors.lavender, colors.text, colors.gold, colors.lavender, colors.text];

function blockStyle(block: MarkdownBlock, fontSize: number) {
  const size = fontSize + headingSizes[block.heading];
  return [
    doc.paragraph,
    { fontSize: size, lineHeight: Math.ceil(size * 1.5) },
    !!block.heading && [doc.heading, { color: headingColors[block.heading] }],
    block.quoteDepth > 0 && doc.quote,
    block.indent > 0 && { marginLeft: 16 * block.indent, marginBottom: 5 },
    block.type === 'code' && [doc.code, { fontSize: fontSize - 2 }],
  ];
}

const RenderedBlock = memo(function RenderedBlock({ block, fontSize, resolve, editable }: {
  block: MarkdownBlock; fontSize: number; resolve: ResolveImage; editable: boolean;
}) {
  if (block.type === 'rule') return <View style={doc.rule} />;
  if (block.type === 'empty') return <View style={doc.empty} />;
  const textStyle = blockStyle(block, fontSize);
  if (block.type === 'code') return <Text selectable={!editable} style={textStyle}>{block.text.trimEnd()}</Text>;
  if (block.type === 'table') return <View style={doc.table}>
    {block.cells?.map((row, index) => <View key={index} style={doc.tableRow}>
      {row.map((tokens, column) =>
        <Text key={column} selectable={!editable} style={[doc.cell, { fontSize }, index === 0 && doc.heading]}>
          <Inline tokens={tokens} />
        </Text>)}
    </View>)}
  </View>;
  const parts: ReactNode[] = [];
  let inline: MarkdownToken[] = [];
  let prefix = block.prefix;
  function flush() {
    if (inline.length || prefix) {
      parts.push(<Text key={parts.length} selectable={!editable} style={textStyle}>
        {prefix}<Inline tokens={inline} />
      </Text>);
      inline = [];
      prefix = '';
    }
  }
  for (const token of block.tokens) {
    if (token.type === 'wiki_image' || token.type === 'image') {
      flush();
      parts.push(<EmbeddedImage key={parts.length} token={token} resolve={resolve} />);
    } else inline.push(token);
  }
  flush();
  return <>{parts}</>;
});

type Edit = { source: string; block: MarkdownBlock; leading: string };

function viewBlocks(content: string) {
  const blocks = markdownBlocks(content);
  const last = blocks.at(-1);
  if (last?.type !== 'empty' || last.to !== content.length) blocks.push({
    from: content.length, to: content.length, type: 'empty', heading: 0, quoteDepth: 0,
    indent: 0, prefix: '', tokens: [], text: '',
  });
  return blocks;
}

function MarkdownView({ content, fontSize, live, resolve, onDraft }: {
  content: string; fontSize: number; live: boolean; resolve: ResolveImage; onDraft: (value: string) => void;
}) {
  const [edit, setEdit] = useState<Edit>();
  if (!live && edit) setEdit(undefined);
  const layout = edit?.source ?? content;
  const blocks = useMemo(() => viewBlocks(layout), [layout]);

  function activate(block: MarkdownBlock) {
    const from = block.from + (edit && block.from > edit.block.from ? content.length - layout.length : 0);
    const current = content === layout ? [block] : viewBlocks(content);
    const target = current.find(item => item.from === from) ?? current.find(item => item.from < from && item.to >= from);
    if (!target) return;
    const atEnd = target.type === 'empty' && target.from === content.length && !!content;
    const newline = content.match(/\r\n|\r|\n/)?.[0] ?? '\n';
    const trailing = content.slice(-4).match(/[\r\n]+$/)?.[0].match(/\r\n|[\r\n]/g)?.length ?? 0;
    const leading = atEnd ? newline.repeat(Math.max(0, 2 - trailing)) : '';
    setEdit({ source: content, block: target, leading });
  }

  return <FlatList data={blocks} keyExtractor={block => String(block.from)}
    renderItem={({ item: block }) => {
      if (edit?.block.from === block.from) {
        const before = edit.source.slice(0, block.from);
        const after = edit.source.slice(block.to);
        const valueStart = block.from + (content.length > block.from ? edit.leading.length : 0);
        return <TextInput autoFocus multiline scrollEnabled={false} autoCapitalize="none" autoCorrect={false}
          spellCheck={false} accessibilityLabel="Edit Markdown block"
          placeholder={layout ? undefined : 'Start writing…'} placeholderTextColor={colors.muted}
          value={content.slice(valueStart, content.length - after.length)}
          onChangeText={value => onDraft(before + (value ? edit.leading + value : '') + after)}
          onBlur={() => setEdit(current => current === edit ? undefined : current)}
          style={[blockStyle(block, fontSize), doc.liveInput]} />;
      }
      const rendered = <RenderedBlock block={block} fontSize={fontSize} resolve={resolve} editable={live} />;
      const append = block.type === 'empty' && block === blocks.at(-1);
      if (!live) return append ? <View style={doc.add} /> : rendered;
      return <Pressable onPress={() => activate(block)} accessibilityRole="button"
        accessibilityLabel={append ? 'Add paragraph' : block.type === 'empty' ? 'Edit empty line' : undefined}
        style={append && doc.add}>
        {!layout ? <Text style={doc.placeholder}>Start writing…</Text> : rendered}
      </Pressable>;
    }}
    contentContainerStyle={doc.read} keyboardShouldPersistTaps="handled" removeClippedSubviews={false} windowSize={7} />;
}

export function DocumentPane({ document, fontSize, saving, onDraft, onSave, imageEnvironment, imageLocation }: {
  document: Document;
  fontSize: number;
  saving: boolean;
  onDraft: (value: string) => void;
  onSave: () => void;
  imageEnvironment: ImageEnvironment;
  imageLocation: ImageLocation;
}) {
  const { entry, draft, original, mode } = document;
  const dirty = draft !== original;
  const resolve = useMemo(() => documentImageResolver(entry, imageEnvironment, imageLocation),
    [entry, imageEnvironment, imageLocation]);
  const markdown = isMarkdown(entry);
  const live = markdown && mode === 'live';
  if (mode === 'source' || markdown) {
    return (
      <View style={doc.editor}>
        {markdown && mode !== 'source'
          ? <MarkdownView content={draft} fontSize={fontSize} live={live} resolve={resolve} onDraft={onDraft} />
          : <TextInput accessibilityLabel="File contents" multiline value={draft}
              onChangeText={onDraft} autoCapitalize="none" autoCorrect={false} spellCheck={false}
              placeholder="Start writing…" placeholderTextColor={colors.muted}
              style={[doc.input, { fontSize, lineHeight: Math.ceil(fontSize * 1.55) }]} />}
        {mode !== 'read' && <View style={doc.editorBar}>
          <Text style={styles.label}>{saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !dirty || saving }}
            disabled={!dirty || saving} onPress={onSave}
            style={[doc.save, (!dirty || saving) && { opacity: 0.45 }]}>
            <Save size={17} color={colors.lavender} />
            <Text style={styles.buttonText}>Save</Text>
          </Pressable>
        </View>}
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={doc.read} keyboardShouldPersistTaps="handled">
      <Text selectable style={[doc.paragraph, { fontSize, lineHeight: Math.ceil(fontSize * 1.5) }]}>{draft || 'Empty file'}</Text>
    </ScrollView>
  );
}

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
const doc = StyleSheet.create({
  editor: { flex: 1 },
  input: { flex: 1, padding: 20, paddingTop: 19, color: colors.text, fontFamily: mono, textAlignVertical: 'top' },
  liveInput: { paddingVertical: 0, paddingHorizontal: 0, textAlignVertical: 'top' },
  editorBar: {
    minHeight: 58, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', borderTopWidth: 1, borderColor: colors.line,
  },
  save: {
    paddingHorizontal: 16, minHeight: 44, flexDirection: 'row', alignItems: 'center',
    gap: 8, backgroundColor: colors.selected, borderRadius: 12,
  },
  read: { padding: 23, paddingBottom: 55, maxWidth: 730, width: '100%', alignSelf: 'center' },
  paragraph: { color: colors.text, marginBottom: 16 },
  heading: { fontWeight: '700', marginBottom: 12 },
  quote: { borderLeftWidth: 2, borderColor: colors.lavender, paddingLeft: 13, color: colors.muted },
  code: {
    color: colors.text, backgroundColor: colors.rail, fontFamily: mono,
    padding: 16, borderRadius: 9, lineHeight: 22, marginBottom: 16,
  },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 16 },
  table: { marginBottom: 16, borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  cell: { flex: 1, color: colors.text, padding: 8 },
  empty: { minHeight: 8 },
  add: { minHeight: 44 },
  placeholder: { paddingVertical: 12, color: colors.muted },
  image: { width: '100%', maxWidth: 620, maxHeight: 640, alignSelf: 'center', marginBottom: 16 },
  missing: { color: colors.muted, alignSelf: 'center', marginBottom: 16 },
});
