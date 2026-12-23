import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseOptions, resolveUI } from '../src/agent-options.ts';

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

test('Connect agent responds to account state and conditional styling without losing its identity',()=>{
  const labels = [{target:'agent',when:'connected',title:'Base camp',subtitle:'Open workshop',size:30,subtitleSize:12},
    {target:'agent',when:'night',color:'#BA9867'},{target:'agent',visible:false,action:'home'}];
  const toggled=connected=>parseOptions(JSON.stringify({connected,ui:labels}));
  assert.equal(resolveUI(toggled(false),'agent').title,undefined);
  assert.equal(resolveUI(parseOptions('{"connected":true}'),'agent').title,'/mnt/sinai');
  assert.equal(resolveUI(parseOptions('{"connected":true}'),'agent').subtitle,'Talk to YHWH');
  const p=resolveUI({...toggled(true),night:true},'agent');
  assert.equal(p.title,'Base camp');
  assert.equal(p.subtitle,'Open workshop');
  assert.equal(p.subtitleSize,12);
  assert.equal(p.color,'#BA9867');
  assert.equal(p.action,undefined);
  assert.equal(p.visible,undefined);
  assert.equal(resolveUI(toggled(false),'agent').title,undefined);
});

test('Ordered customizations respect orientation, original menu labels and limits',()=>{
  const d=parseOptions(JSON.stringify({ui:[
    {target:'extra1',title:'Bookmarks',action:'places',order:26},
    {target:'row',match:'Settings',title:'Preferences',size:200},
    {target:'row',when:'landscape',size:21},
    {target:'row',when:'landscape',size:22},
    {target:'unknown',title:'ignore'}]}));
  assert.equal(resolveUI(d,'extra1').action,'places');
  assert.equal(resolveUI(d,'row','Settings').title,'Preferences');
  assert.equal(resolveUI(d,'row','Settings').size,undefined);
  assert.equal(resolveUI({...d,landscape:true},'row','Search').size,22);
  assert.equal(resolveUI(d,'row','Search').title,undefined);
  assert.deepEqual(resolveUI(d,'unknown'),{});
});
