import { Image } from 'expo-image';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { resolveUI, type Part } from './agent-options';
import { showAgent, supportsAgent, usePresentation } from './agent-presentation';
import { PullToRefresh } from './pull-to-refresh';

function edge(align: Part['align']): 'flex-start' | 'center' | 'flex-end' {
  return align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start';
}

// Omit unset properties so the existing style sheet remains the default.
function frame(p: Part): ViewStyle {
  const style: { -readonly [K in keyof ViewStyle]: ViewStyle[K] } = {};
  if (p.background) style.backgroundColor = p.background;
  if (p.borderColor) style.borderColor = p.borderColor;
  if (p.borderWidth != null || p.borderColor) style.borderWidth = p.borderWidth ?? 1;
  if (p.radius != null) style.borderRadius = p.radius;
  if (p.padding != null) style.paddingHorizontal = style.paddingVertical = p.padding;
  if (p.width === 'full') style.width = '100%';
  else if (p.width === 'fit') style.alignSelf = edge(p.align);
  return style;
}

function lettering(p: Part, secondary = false): TextStyle {
  const style: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {};
  const size = secondary ? p.subtitleSize : p.size;
  const color = secondary ? p.subtitleColor ?? p.color : p.color;
  if (color) style.color = color;
  if (size) {
    style.fontSize = size;
    style.lineHeight = Math.ceil(size * 1.28);
  }
  if (p.font) style.fontFamily = p.font;
  if (p.bold != null) style.fontWeight = p.bold ? '700' : '400';
  if (p.align) style.textAlign = p.align;
  return style;
}

function label(p: Part, fallback: string) {
  return (p.icon ? p.icon + ' ' : '') + (p.title || fallback);
}

function caption(p: Part) {
  return p.subtitle ? <Text style={[welcome.subtitle, lettering(p, true)]}>{p.subtitle}</Text> : null;
}

function DayClock({part}: {part: Part}) {
  const options = usePresentation();
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{
    const timer=setTimeout(()=>setNow(new Date()),60000 - Date.now()%60000);
    return ()=>clearTimeout(timer);
  },[now]);
  const progress=Math.floor((60*now.getHours()+now.getMinutes())/14.4);
  const color=part.color ?? options.accent ?? '#bfe2c8';
  return <View style={[welcome.clock, frame(part)]}>
    {(part.title || part.icon) && <Text style={[{color},lettering(part)]}>{label(part,'')}</Text>}
    {options.showDate && <Text style={[{color,fontSize:16},lettering(part,true)]}>{now.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</Text>}
    {(options.showClock || (part.visible && !options.showDate && !options.showProgress)) &&
      <Text accessibilityLabel="Local clock" style={[{color,fontSize:38,fontVariant:['tabular-nums']},lettering(part)]}>
        {now.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:!options.clock24})}
      </Text>}
    {options.showProgress && <View accessible accessibilityLabel="Day progress" accessibilityRole="progressbar"
      accessibilityValue={{min:0,max:100,now:progress}} style={welcome.meter}>
      <View style={{backgroundColor:color,height:6,width:`${progress}%`}} />
    </View>}
    {caption(part)}
  </View>;
}

export function Welcome({ artwork, samuel, onPlaces, onHome, onRefresh }: {
  onRefresh: () => void;
  artwork: boolean;
  samuel: boolean;
  onPlaces: () => void;
  onHome: () => void;
}) {
  const options = usePresentation();
  const parts: {key: string, order: number, node: ReactNode}[] = [];
  const canUseAgent = supportsAgent && !samuel;
  const openWorkshop = () => showAgent(options);
  const shortcuts = {agent:openWorkshop, places:onPlaces, home:onHome, refresh:onRefresh};
  const add = (key: string, p: Part, order: number, node: ReactNode, visible = true) => {
    if (key === 'agent' || (p.visible ?? visible)) parts.push({key,order:p.order ?? order,node});
  };

  function textPart(key: string, p: Part, order: number, fallback: string, base: TextStyle, visible = true) {
    add(key,p,order,
      <View style={[key.startsWith('extra') && welcome.extra, frame(p)]}>
        <Text accessibilityRole={key === 'title' ? 'header' : undefined}
          style={[base,lettering(p)]}>{label(p,fallback)}</Text>
        {caption(p)}
      </View>,visible);
  }

  // Control identity comes from the slot, never from a generated label or action.
  function button(key: string, p: Part, fallback: string, press: () => void, hint?: string) {
    const title = label(p,fallback);
    const accessible = [p.icon ? title : p.title || hint || title, p.subtitle].filter(Boolean).join(', ');
    const agent = key === 'agent';
    const extra = key.startsWith('extra');
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={accessible} onPress={press}
      style={({pressed})=>[welcome.action, agent && welcome.agent, extra && welcome.extra,
        (p.subtitle || p.title) ? {paddingHorizontal:14,paddingVertical:8} : undefined,
        agent && p.align ? {alignSelf:edge(p.align)} : undefined,
        agent && !followsActions ? {marginTop:0} : undefined,
        p.align && {alignItems:edge(p.align)}, frame(p), pressed && welcome.pressed]}>
      <Text style={[agent || extra ? welcome.agentLabel : welcome.actionText,
        (agent || extra) && {color:options.accent ?? '#bfe2c8'},lettering(p)]}>{title}</Text>
      {caption(p)}
    </Pressable>;
  }

  const art = resolveUI(options,'art');
  const showArt = art.visible ?? options.showArt ?? artwork;
  const picture = <Image source={require('../assets/wadi-el-hol.png')} style={[welcome.art,
    art.order != null && {width:'100%',height:'100%',right:0,bottom:0},
    art.align === 'left' && {left:13,right:undefined},
    art.align === 'center' && {alignSelf:'center',right:undefined}]} contentFit="contain"
    contentPosition={art.align === 'left' ? 'bottom left' : art.align === 'center' ? 'center' : 'bottom right'} />;
  if (art.order != null && showArt) add('art',art,art.order,
    <View style={[welcome.inlineArt, frame(art)]} importantForAccessibility="no-hide-descendants">{picture}</View>);

  const marks = resolveUI(options,'marks');
  add('marks',marks,10,
    <View style={[welcome.marks,marks.align && {justifyContent:edge(marks.align)},frame(marks)]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={require('../assets/welcome-ld.png')} style={welcome.ld} contentFit="contain" />
      <Image source={require('../assets/welcome-yhwh.png')} style={welcome.yhwh} contentFit="contain" />
      <Image source={require('../assets/welcome-shan-san.png')} style={welcome.shan} contentFit="contain" />
    </View>);

  textPart('title',resolveUI(options,'title'),20,'Welcome to We.',
    {...welcome.title,fontSize:options.headingSize ?? 33,color:options.accent ?? '#e1d5b9'});
  const clock = resolveUI(options,'clock');
  add('clock',clock,30,<DayClock part={clock}/>,!!(options.showClock || options.showDate || options.showProgress));
  textPart('question',resolveUI(options,'question'),40,'Where are you?',welcome.question);

  const places = resolveUI(options,'places');
  const home = resolveUI(options,'home');
  const actions = resolveUI(options,'actions');
  const buttons = [
    {order:places.order ?? (options.homeFirst ? 2 : 1), show:places.visible !== false,
      node:button('places',places,'cd',onPlaces,'cd, bookmarked folders')},
    {order:home.order ?? (options.homeFirst ? 1 : 2), show:home.visible !== false,
      node:button('home',home,'~',onHome,samuel ? '~, Samuel Mode folder' : '~, device home')},
  ].filter(b=>b.show).sort((a,b)=>a.order-b.order);
  if (buttons.length) add('actions',actions,50,
    <View style={[welcome.actions,actions.align && {justifyContent:edge(actions.align)},frame(actions)]}>
      {buttons.map(b=>b.node)}
    </View>);

  if (canUseAgent) {
    const agent = resolveUI(options,'agent');
    const label=options.connected?'Agent tools':'Connect agent';
    add('agent',agent,60,button('agent',agent,agent.icon != null ? label : '▣ '+label,openWorkshop,label));
  }
  textPart('greeting',resolveUI(options,'greeting'),70,'Ah! There you are.',welcome.greeting,options.showGreeting !== false);
  textPart('signoff',resolveUI(options,'signoff'),80,'Hey Abe, can I stay with you for a bit?',welcome.greeting,options.showGreeting !== false);

  for (let i=1;i<=8;i++) {
    const key = `extra${i}` as const;
    const p = resolveUI(options,key);
    if (!p.title || (p.action === 'agent' && !canUseAgent)) continue;
    if (p.action) add(key,p,80+i,button(key,p,p.title,shortcuts[p.action]));
    else textPart(key,p,80+i,p.title,welcome.extraLabel);
  }

  parts.sort((a,b)=>a.order-b.order);
  const followsActions = parts[parts.findIndex(p=>p.key==='agent')-1]?.key === 'actions';
  return (
    <View style={[welcome.surface,options.panel ? {backgroundColor:options.panel} : undefined]}>
      {showArt && art.order == null && (
        <View style={[StyleSheet.absoluteFill,frame(art)]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Svg width="100%" height="100%">
            <Defs>
              <RadialGradient id="wadi-wash" cx="92%" cy="94%" rx="93%" ry="90%">
                <Stop offset="0%" stopColor="#a6764a" stopOpacity={0.22} />
                <Stop offset="100%" stopColor="#a6764a" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect x={0} y={0} width="100%" height="100%" fill="url(#wadi-wash)" />
          </Svg>
          {picture}
        </View>
      )}
      <PullToRefresh onRefresh={onRefresh}>
        {scroll => <ScrollView {...scroll} contentContainerStyle={welcome.content} showsVerticalScrollIndicator={false}>
          {parts.map(part=><Fragment key={part.key}>{part.node}</Fragment>)}
        </ScrollView>}
      </PullToRefresh>
    </View>
  );
}

const welcome = StyleSheet.create({
  extra: { marginBottom: 16 },
  extraLabel: { fontSize: 17, color: '#e1d5b9' },
  subtitle: { fontSize: 13, color: '#bac3b9', marginTop: 3 },
  inlineArt: { height: 150, marginBottom: 16 },
  clock:{marginTop:17,gap:5},
  meter:{borderRadius:3,backgroundColor:'#ffffff24',overflow:'hidden',height:6},
  agent:{alignSelf:'flex-start',borderRadius:3,borderWidth:2,paddingHorizontal:14,marginBottom:16,marginTop:-16},
  agentLabel:{fontFamily:'monospace',fontWeight:'700',fontSize:15},
  surface: { flex: 1, backgroundColor: '#2e373e', overflow: 'hidden' },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 24, paddingTop: 30, paddingBottom: 35 },
  art: { position: 'absolute', width: '88%', maxWidth: 600, height: '38%', right: 13, bottom: 13, opacity: 0.31 },
  marks: { flexDirection: 'row', alignItems: 'center', columnGap: 25, marginBottom: 20 },
  ld: { width: 40, height: 51 },
  yhwh: { width: 96, height: 36 },
  shan: { width: 61, height: 33 },
  title: { color: '#e1d5b9', fontSize: 33, fontWeight: '700', letterSpacing: -0.9 },
  question: { color: '#e1d5b9', fontSize: 18, fontWeight: '600', marginTop: 15 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 32, marginBottom: 31 },
  action: {
    minWidth: 64, minHeight: 49, maxWidth: '100%', alignItems: 'center', justifyContent: 'center',
    borderRadius: 7, borderWidth: 1, borderColor: '#5b665e', backgroundColor: '#3c4b42',
  },
  pressed: { backgroundColor: '#52665a' },
  actionText: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }), color: '#a5d0b7', fontSize: 22 },
  greeting: { color: '#bac3b9', fontSize: 16, lineHeight: 25, marginBottom: 20 },
});
