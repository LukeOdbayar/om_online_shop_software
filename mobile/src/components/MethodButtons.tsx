// Cash, card, bank transfer, QPay. Used by Sell and by finishing a job.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { METHODS, type PayMethod } from '../api'
import { useI18n } from '../i18n'
import { colors } from '../ui'

export default function MethodButtons({ value, onChange, disabled }: { value: PayMethod; onChange: (m: PayMethod) => void; disabled?: boolean }) {
  const { t } = useI18n()
  return (
    <View style={styles.box}>
      {METHODS.map((m) => (
        <Pressable
          key={m}
          style={[styles.one, m === value && styles.on]}
          disabled={disabled}
          onPress={() => onChange(m)}
          accessibilityRole="radio"
          accessibilityState={{ checked: m === value }}
        >
          <Text style={[styles.text, m === value && styles.textOn]}>{t(`pay.${m}`)}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  one: { flexGrow: 1, flexBasis: '45%', minHeight: 56, borderRadius: 12, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  on: { borderColor: colors.blue, backgroundColor: colors.blue },
  text: { fontSize: 18, fontWeight: '600', color: colors.text, textAlign: 'center' },
  textOn: { color: colors.white },
})
