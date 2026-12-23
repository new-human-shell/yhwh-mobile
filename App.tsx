import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { FilesScreen } from './src/files-screen';
import { PresentationProvider } from './src/agent-presentation';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <PresentationProvider><FilesScreen /></PresentationProvider>
    </SafeAreaProvider>
  );
}
