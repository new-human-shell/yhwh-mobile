import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseOptions } from '../src/agent-options.ts';

test('Unsupported options leave controls unchanged',()=>{
  for (const data of ['{', 'null', '[]', ' '.repeat(2200), '{"unrecognized":"value","samuel":false,"headingSize":5000,"iconSize":null,"accent":"white","theme":"red"}']){
    const value=parseOptions(data);
    for (const k of ['unrecognized','samuel','headingSize','iconSize','accent','panel'])assert.equal(value[k],undefined);
  }
  assert.notEqual(parseOptions('{"accent":"#000000"}').accent,'#000000');
});

test('The bundled presets translate to presentation options and can be undone',()=>{
  const spec = readFileSync(new URL('../modules/yhwh-agent/android/src/main/assets/agent/native-agent.js',import.meta.url),'utf8');
  let payload, saved='{}', closed=false;
  vm.runInNewContext(spec,{
    window:{SettingsHost:{
      name:()=> 'YHWH Mobile',
      apply:value=>{saved=value;return true},
      close:()=>{closed=true}
    }},
    Workshop:{setup:config=>{payload=config}}
  });
  const [day,theme]=payload.examples;
  assert.equal(payload.name,'YHWH Mobile');
  payload.apply({...day.tool.options,...theme.tool.options});
  const options=parseOptions(saved);
  assert.equal(options.homeFirst,true);
  assert.equal(options.showClock,true);
  assert.equal(options.clock24,true);
  assert.equal(options.showProgress,true);
  assert.equal(options.headingSize,38);
  assert.equal(options.panel,'#17291e');
  assert.equal(closed,false);
  payload.actions.done.run();
  assert.equal(closed,true);
  payload.apply({});
  assert.equal(parseOptions(saved).headingSize,undefined);
});
