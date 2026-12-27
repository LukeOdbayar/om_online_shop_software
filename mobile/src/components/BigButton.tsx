// The button used everywhere: big, one clear word or two.
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { colors, ui } from '../ui'

type Props = {
  title: string
  onPress: () => void
  kind?: 'primary' | 'green' | 'outline'
  busy?: boolean // working on it: shows a wheel and can't be pressed again
  disabled?: boolean
  label?: string // for screen readers, when the title alone is not clear
  style?: StyleProp<ViewStyle>
}

export default function BigButton({ title, onPress, kind = 'primary', busy, disabled, label, style }: Props) {
  const off = busy || disabled
  return (
    <Pressable
      style={({ pressed }) => [ui.btn, styles.btn, styles[kind], pressed && ui.dim, disabled && ui.off, style]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: off, busy }}
    >
      {busy && <ActivityIndicator color={kind === 'outline' ? colors.blue : colors.white} />}
      <Text style={[styles.text, kind === 'outline' && styles.outlineText]}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  btn: { height: 'auto', minHeight: 56, paddingVertical: 10, flexDirection: 'row', gap: 10 },
  primary: { backgroundColor: colors.blue },
  green: { backgroundColor: colors.green },
  outline: { borderWidth: 2, borderColor: colors.blue, backgroundColor: colors.white },
  text: { color: colors.white, fontSize: 19, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  outlineText: { color: colors.blue },
})
