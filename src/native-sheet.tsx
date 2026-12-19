import { BottomSheet, RNHostView } from '@expo/ui';
import type { ReactElement } from 'react';
import { KeyboardAvoidingView, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type NativeSheetProps = {
  open: boolean;
  tall?: boolean;
  fullScreen?: boolean;
  background: string;
  onClose: () => void;
  onAfterClose: () => void;
  children: ReactElement;
};

export function NativeSheet({ open, tall, fullScreen, background, onClose, children }: NativeSheetProps) {
  const { top, bottom } = useSafeAreaInsets();
  // In a Compose sheet the embedded React view can collapse when the
  // keyboard changes size. Give the sign-in form its own Android window.
  if (fullScreen) return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}
      statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding"
        style={{ flex: 1, backgroundColor: background, paddingTop: top, paddingBottom: bottom }}>
        {children}
      </KeyboardAvoidingView>
    </Modal>
  );
  return (
    <BottomSheet isPresented={open} onDismiss={onClose}
      contentPadding={{ top: 14, bottom: 0, left: 0, right: 0 }}
      containerColor={background} snapPoints={tall ? ['full'] : [{ fraction: 0.66 }, 'full']}>
      <RNHostView>{children}</RNHostView>
    </BottomSheet>
  );
}
