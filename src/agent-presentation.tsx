import { requireOptionalNativeModule } from 'expo';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Alert, AppState, Platform, useWindowDimensions } from 'react-native';
import { agentTheme } from './theme';
import { parseOptions, type Options } from './agent-options';

const moduleApi = requireOptionalNativeModule<{
  agentSettings(): string;
  openAgent(theme: string): Promise<void>;
  addListener(event: 'onAgentDismiss', listener: () => void): { remove(): void };
}>('YhwhAgent');

export const supportsAgent = !!moduleApi;
export function showAgent(options: Options = {}) {
  void moduleApi?.openAgent(JSON.stringify(agentTheme(options))).catch(() => Alert.alert('YHWH','Please reopen the agent.'));
}

function read() {
  try { return parseOptions(moduleApi?.agentSettings()); }
  catch { return {}; }
}

const Presentation = createContext<Options>({});
export function usePresentation() { return useContext(Presentation); }
export function PresentationProvider({children}:{children:ReactNode}) {
  const [options,setOptions]=useState<Options>(read);
  const {width,height}=useWindowDimensions();
  const isNight=()=>{const h=new Date().getHours();return h<6||h>=18};
  const [night,setNight]=useState(isNight);
  useEffect(()=>{
    if (!moduleApi) return;
    const subscription=AppState.addEventListener('change',status=>{
      if(status==='active'){setOptions(read());setNight(isNight())}
    });
    const workshop = Platform.OS === 'ios' ? moduleApi.addListener('onAgentDismiss', () => setOptions(read())) : null;
    const timer=setInterval(()=>setNight(isNight()),60000);
    return ()=>{clearInterval(timer);subscription.remove();workshop?.remove()};
  },[]);
  return <Presentation.Provider value={{...options,landscape:width>height,night}}>{children}</Presentation.Provider>;
}
