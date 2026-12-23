import { requireOptionalNativeModule } from 'expo';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { parseOptions, type Options } from './agent-options';

const moduleApi = Platform.OS === 'android' ? requireOptionalNativeModule<{
  agentSettings(): string;
  openAgent(): Promise<void>;
}>('YhwhAgent') : null;

export const supportsAgent = !!moduleApi;
export function showAgent() {
  void moduleApi?.openAgent().catch(() => Alert.alert('YHWH','Please reopen the agent.'));
}

function read() {
  try { return parseOptions(moduleApi?.agentSettings()); }
  catch { return {}; }
}

const Presentation = createContext<Options>({});
export function usePresentation() { return useContext(Presentation); }
export function PresentationProvider({children}:{children:ReactNode}) {
  const [options,setOptions]=useState(read);
  useEffect(()=>{
    if (!moduleApi) return;
    const subscription=AppState.addEventListener('change',status=>{
      if(status==='active')setOptions(read());
    });
    return ()=>subscription.remove();
  },[]);
  return <Presentation.Provider value={options}>{children}</Presentation.Provider>;
}
