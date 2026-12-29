import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { colors, agentTheme } from '../src/theme.ts';
import { parseOptions } from '../src/agent-options.ts';
const assets = new URL('../modules/yhwh-agent/android/src/main/assets/agent/',import.meta.url);
const source = readFileSync(new URL('theme.js',assets),'utf8');
function run(palette) {
  const dataset={}, tokens={};
  vm.runInNewContext(source,{window:{SettingsHost:{theme:()=>palette}},
    document:{documentElement:{dataset,style:{setProperty:(key,value)=>tokens[key]=value}}}});
  return {dataset,tokens};
}
test('workshop consumes the same host palette, including saved customizations',()=>{
  const theme=agentTheme(parseOptions('{"theme":"forest","accent":"#c9eabb"}'));
  const {dataset,tokens}=run(JSON.stringify(theme));
  assert.equal(dataset.agentMode,'dark');
  assert.equal(tokens['--agent-background'],'#17291e');
  assert.equal(tokens['--agent-accent'], theme.accent);
  assert.equal(tokens['--agent-text'],colors.text);
  assert.equal(tokens['--agent-panel'],colors.panel);
  assert.equal(tokens['--agent-onAccent'],colors.background);
});
test('portable host theme supports light palettes and rejects non-color values',()=>{
  assert.deepEqual(run('{"mode":"light","background":"#ffffff","text":"url(https://example.com)","bad":"#000000"}'),
    {dataset:{agentMode:'light'},tokens:{'--agent-background':'#ffffff'}});
  assert.deepEqual(run('malformed'),{dataset:{},tokens:{}});
});
test('workshop uses host tokens for inputs, buttons and dialog surfaces',()=>{
  const base=readFileSync(new URL('base.css',assets),'utf8');
  const workshop=readFileSync(new URL('workshop.css',assets),'utf8');
  const html=readFileSync(new URL('index.html',assets),'utf8');
  assert.ok(html.indexOf('theme.js')<html.indexOf('workshop.js'));
  assert.match(base,/background: var\(--agent-background\)/);
  assert.match(base,/prefers-color-scheme:dark/);
  for(const token of ['panel','text','raised','line','accent','muted','onAccent']) assert.ok(workshop.includes('--agent-'+token));
  assert.match(workshop,/background:var\(--ws-bg\);color:var\(--ws-fg\)/);
  assert.match(workshop,/color:var\(--ws-on-accent\)/);
});
