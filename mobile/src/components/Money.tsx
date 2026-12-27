// Money: as text ("150,000₮") and as a box to type it in.
import { Text, TextInput, type StyleProp, type TextInputProps, type TextStyle } from 'react-native'
import { formatMoney, group } from '../format'
import { ui } from '../ui'

export default function Money({ value, style }: { value: number; style?: StyleProp<TextStyle> }) {
  return <Text style={[ui.strong, style]}>{formatMoney(value)}</Text>
}

// value null = the box is empty. Only digits can be typed; they are shown in groups: 1,500,000.
type InputProps = Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText'> & { value: number | null; onChange: (value: number | null) => void }

export function MoneyInput({ value, onChange, style, ...rest }: InputProps) {
  return (
    <TextInput
      {...rest}
      style={[ui.input, { fontSize: 22, fontWeight: '700' }, style]}
      value={value === null ? '' : group(value)}
      onChangeText={(text) => {
        const digits = text.replace(/\D/g, '').slice(0, 12)
        onChange(digits ? Number(digits) : null)
      }}
      keyboardType="number-pad"
    />
  )
}
