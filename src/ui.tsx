import type { LucideIcon } from 'lucide-react-native';
import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { NativeSheet } from './native-sheet';
import { usePresentation } from './agent-presentation';
import { resolveUI, type Part } from './agent-options';

function frame(p:Part):ViewStyle {
  const style: { -readonly [K in keyof ViewStyle]: ViewStyle[K] } ={};
  if(p.background)style.backgroundColor=p.background;
  if(p.radius!==undefined)style.borderRadius=p.radius;
  if(p.borderWidth!==undefined)style.borderWidth=p.borderWidth;
  if(p.borderColor)style.borderColor=p.borderColor;
  if(p.padding!==undefined)style.paddingHorizontal=style.paddingVertical=p.padding;
  return style;
}

export const colors = {
  background: '#1b1b20',
  rail: '#17171c',
  panel: '#24232a',
  raised: '#2b2932',
  line: '#37343e',
  text: '#eae7ef',
  muted: '#aaa6b5',
  lavender: '#c5b3f3',
  selected: '#3b304f',
  gold: '#d8bc86',
  danger: '#f0a7a7',
};

export function IconButton({ icon: Icon, label, onPress, disabled, active, style }: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const agent=usePresentation();
  const icon=resolveUI(agent,'icon',label);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.icon, style, frame(icon), (pressed || active) && styles.highlight, disabled && styles.disabled]}>
      <Icon size={Math.min(icon.size ?? agent.iconSize ?? 21,36)} strokeWidth={1.65} color={icon.color ?? (active ? agent.accent ?? colors.lavender : colors.muted)} />
    </Pressable>
  );
}

export function RowAction({ icon: Icon, label, detail, onPress, danger, accessibilityLabel }: {
  icon: LucideIcon;
  label: string;
  detail?: string;
  accessibilityLabel?: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const agent=usePresentation();
  const row=danger ? {} as Part : resolveUI(agent,'row',label);
  const tint = danger ? colors.danger : row.color ?? colors.text;
  const caption=row.match ? row.subtitle ?? detail : detail;
  const name=row.match ? row.title ?? label : label;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({ pressed }) => [styles.action, {minHeight:agent.buttonSize ?? 53}, frame(row), pressed && styles.highlight]}>
      <Icon size={agent.iconSize ?? 20} color={danger ? tint : agent.accent ?? colors.lavender} strokeWidth={1.65} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.actionLabel, { color: tint, fontSize:row.size ?? agent.labelSize ?? 16,
          fontFamily:row.font,fontWeight:row.bold?'700':'400' }]}>{name}</Text>
         {!!caption && <Text style={[styles.detail,{fontSize:row.subtitleSize??13,lineHeight:(row.subtitleSize??13)+5,
          color:row.subtitleColor??colors.muted,fontFamily:row.font}]}>{caption}</Text>}
      </View>
    </Pressable>
  );
}

export function Sheet({ open, title, onClose, onAfterClose, children, tall, fullScreen, editingName, wrapTitle, scroll = true }: {
  open: boolean;
  title: string;
  onClose: () => void;
  onAfterClose: () => void;
  children: ReactNode;
  tall?: boolean;
  fullScreen?: boolean;
  editingName?: boolean;
  wrapTitle?: boolean;
  scroll?: boolean;
}) {
  const options=usePresentation();
  const heading=resolveUI(options,'sheet',title);
  const backgroundColor=options.panel ?? colors.panel;
  return (
    // Start naming at the top of a fully expanded sheet, even when the previous menu was scrolled.
    <NativeSheet open={open} tall={tall || editingName} fullScreen={fullScreen} background={backgroundColor}
      onClose={onClose} onAfterClose={onAfterClose}>
      <View style={[styles.sheetContent,{backgroundColor}]}>
        <View style={[styles.sheetHeader,frame(heading)]}>
          <View style={{flex:1}}>
            <Text style={{color:heading.color??colors.text,fontSize:heading.size??21,fontFamily:heading.font,
              fontWeight:heading.bold===false?'400':'700'}} numberOfLines={wrapTitle ? undefined : 1}>
              {heading.match ? heading.title??title : title}
            </Text>
            {heading.match && !!heading.subtitle && <Text style={{color:heading.subtitleColor??colors.muted,
              fontSize:heading.subtitleSize??13}}>{heading.subtitle}</Text>}
          </View>
          <IconButton icon={X} label="Close menu" onPress={onClose} />
        </View>
        {scroll ? <ScrollView key={editingName ? 'name' : 'menu'} nestedScrollEnabled automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScroll}>
          {children}
        </ScrollView> : children}
      </View>
    </NativeSheet>
  );
}

export const styles = StyleSheet.create({
  icon: { width: 48, height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  highlight: { backgroundColor: colors.selected },
  disabled: { opacity: 0.4 },
  detail: { color: colors.muted, fontSize: 13, marginTop: 3, lineHeight: 18 },
  group: { backgroundColor: colors.raised, borderRadius: 15, overflow: 'hidden', marginBottom: 12 },
  action: {
    minHeight: 53, paddingVertical: 11, paddingHorizontal: 15, flexDirection: 'row',
    alignItems: 'center', gap: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  actionLabel: { fontSize: 16, color: colors.text },
  sheetContent: { flex: 1, backgroundColor: colors.panel },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingLeft: 24,
  },
  sheetTitle: { fontSize: 21, fontWeight: '700', color: colors.text, flex: 1 },
  sheetScroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  label: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  message: { color: colors.muted, fontSize: 15, lineHeight: 23, paddingHorizontal: 22, paddingVertical: 18 },
  button: {
    minHeight: 48, borderRadius: 12, backgroundColor: colors.selected, paddingHorizontal: 18,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start',
  },
  buttonText: { color: colors.lavender, fontSize: 15, fontWeight: '700' },
});
