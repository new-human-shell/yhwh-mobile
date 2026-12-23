// The same control IDs are used by the editor and by the existing native controls.
// One change can be scoped to a device state. Later changes override only the
// attributes they specify. No saved rule can change the checked connection flag.
export type Part = {
  target?:string; match?:string; when?:string;
  title?:string; subtitle?:string; icon?:string;
  color?:string; subtitleColor?:string; background?:string; borderColor?:string;
  size?:number; subtitleSize?:number; font?:'monospace'|'serif'|'sans-serif';
  bold?:boolean; radius?:number; align?:'left'|'center'|'right'; visible?:boolean;
  order?:number; padding?:number; width?:'fit'|'full'; borderWidth?:number;
  action?:'agent'|'places'|'home'|'refresh';
};
type Display = {connected?:boolean; landscape?:boolean; night?:boolean};
const targets=/^(agent|home|places|title|question|greeting|signoff|marks|art|clock|actions|extra[1-8]|row|sheet|icon)$/;
const ruleText=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=n&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(v);

function readRule(input:unknown):Part[] {
  if(!input||typeof input!=='object'||Array.isArray(input))return [];
  const x=input as Record<string,unknown>;
  if(typeof x.target!=='string'||!targets.test(x.target))return [];
  const part:Part={target:x.target};
  if(x.when!==undefined){
    if(!ruleText(x.when,20)||!/^(always|connected|disconnected|portrait|landscape|day|night)$/.test(x.when))return [];
    part.when=x.when;
  }
  if(x.match!==undefined){
    if(!ruleText(x.match,120)||!x.match.trim())return [];
    part.match=x.match.trim();
  }
  for(const k of ['title','subtitle','icon'] as const){
    const v=x[k];
    if(ruleText(v,k==='icon'?10:180)&&(k!=='title'||v.trim()))part[k]=v;
  }
  for(const k of ['color','subtitleColor','background','borderColor'] as const){
    const v=x[k];
    if(typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v))part[k]=v;
  }
  const ranges={size:[10,64],subtitleSize:[9,36],padding:[0,32],radius:[0,48],borderWidth:[0,8],order:[0,999]};
  for(const k of Object.keys(ranges) as (keyof typeof ranges)[]){
    const n=number(x[k],ranges[k][0],ranges[k][1]);
    if(n!==undefined)part[k]=n;
  }
  if(x.font==='monospace'||x.font==='serif'||x.font==='sans-serif')part.font=x.font;
  if(x.align==='left'||x.align==='center'||x.align==='right')part.align=x.align;
  if(x.width==='fit'||x.width==='full')part.width=x.width;
  if(typeof x.bold==='boolean')part.bold=x.bold;
  if(typeof x.visible==='boolean'&&x.target!=='agent')part.visible=x.visible;
  if(x.target.startsWith('extra')&&(x.action==='agent'||x.action==='home'||x.action==='places'||x.action==='refresh'))part.action=x.action;
  return [part];
}

export function resolveUI(options:Options,target:string,label?:string):Part {
  const flags:Record<string,boolean>={always:true,connected:!!options.connected,disconnected:!options.connected,
    landscape:!!options.landscape,portrait:!options.landscape,night:!!options.night,day:!options.night};
  const result:Part=target==='agent'&&options.connected?
    {title:'/mnt/sinai',subtitle:'Talk to YHWH',size:26,subtitleSize:13,font:'monospace'}:{};
  for(const rule of options.ui||[]){
    if(rule.target!==target||!flags[rule.when||'always'])continue;
    if(rule.match&&rule.match.toLowerCase()!==label?.trim().toLowerCase())continue;
    Object.assign(result,rule);
  }
  return result;
}
// The Android presentation layer accepts only these display preferences.
export type Options = Display & {
  ui?: Part[];
  accent?: string;
  panel?: string;
  headingSize?: number;
  buttonSize?: number;
  iconSize?: number;
  labelSize?: number;
  showArt?: boolean;
  showGreeting?: boolean;
  showDate?: boolean;
  showClock?: boolean;
  showProgress?: boolean;
  clock24?: boolean;
  homeFirst?: boolean;
};

function number(n: unknown, min: number, max: number) {
  return typeof n === 'number' && n >= min && n <= max ? Math.round(n) : undefined;
}

function tint(input: unknown) {
  if (typeof input !== 'string' || !/^#[A-Fa-f\d]{6}$/.test(input)) return;
  const rgb = [1,3,5].map(i => parseInt(input.slice(i,i+2),16));
  const light = (x: number) => x <= 10 ? x / 3294.6 : ((x / 255 + .055) / 1.055) ** 2.4;
  while (rgb.reduce((sum,x,i) => sum + [.2126,.7152,.0722][i]*light(x), 0) < .45) {
    for (let i=0;i<3;i++) rgb[i] = Math.min(255,rgb[i]+12);
  }
  return '#' + rgb.map(x => x.toString(16).padStart(2,'0')).join('');
}
const bool = (val: unknown) => typeof val === 'boolean' ? val : undefined;

export function parseOptions(json = '{}'): Options {
  if (typeof json !== 'string' || json.length > 65536) return {};
  try {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const panel = data.theme === 'ocean' ? '#112433' : data.theme === 'forest' ? '#17291e' :
      data.theme === 'plum' ? '#291830' : data.theme === 'black' ? '#000000' : undefined;
    return { panel, accent:tint(data.accent),
      connected:data.connected===true,
      ui:Array.isArray(data.ui)&&data.ui.length<=256 ? data.ui.flatMap(readRule) : [],
      headingSize:number(data.headingSize,20,44), buttonSize:number(data.buttonSize,46,86),
      iconSize:number(data.iconSize,16,32), labelSize:number(data.labelSize,13,23),
      showArt:bool(data.showArt),showGreeting:bool(data.showGreeting),showDate:bool(data.showDate),
      showClock:bool(data.showClock),showProgress:bool(data.showProgress),clock24:bool(data.clock24),
      homeFirst:bool(data.homeFirst),
    };
  } catch { return {}; }
}
