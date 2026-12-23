// The Android presentation layer accepts only these display preferences.
export type Options = {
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
  if (typeof json !== 'string' || json.length > 2048) return {};
  try {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const panel = data.theme === 'ocean' ? '#112433' : data.theme === 'forest' ? '#17291e' :
      data.theme === 'plum' ? '#291830' : data.theme === 'black' ? '#000000' : undefined;
    return { panel, accent:tint(data.accent),
      headingSize:number(data.headingSize,20,44), buttonSize:number(data.buttonSize,46,86),
      iconSize:number(data.iconSize,16,32), labelSize:number(data.labelSize,13,23),
      showArt:bool(data.showArt),showGreeting:bool(data.showGreeting),showDate:bool(data.showDate),
      showClock:bool(data.showClock),showProgress:bool(data.showProgress),clock24:bool(data.clock24),
      homeFirst:bool(data.homeFirst),
    };
  } catch { return {}; }
}
