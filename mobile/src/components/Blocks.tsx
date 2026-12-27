// Small pieces every screen uses: a title with a back button, a coloured box, a status badge, loading.
import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { errorText, useI18n } from '../i18n'
import { colors, ui } from '../ui'
import type { Tone } from '../words'
import BigButton from './BigButton'

const TONES: Record<Tone, { backgroundColor: string; color: string; borderColor: string }> = {
  blue: { backgroundColor: colors.blueSoft, color: colors.blue, borderColor: '#B7C7F3' },
  green: { backgroundColor: colors.greenSoft, color: colors.green, borderColor: '#A6E3C2' },
  yellow: { backgroundColor: colors.yellowSoft, color: colors.yellow, borderColor: '#F2CF7A' },
  red: { backgroundColor: colors.redSoft, color: '#8E1B12', borderColor: '#F4B5AE' },
  grey: { backgroundColor: '#EEF0F4', color: colors.muted, borderColor: colors.line },
}

export function Header({ title, onBack }: { title: string; onBack?: () => void }) {
  const { t } = useI18n()
  return (
    <View style={styles.header}>
      {onBack && (
        <Pressable style={({ pressed }) => [styles.back, pressed && ui.dim]} onPress={onBack} accessibilityRole="button">
          <Text style={styles.backText}>← {t('common.back')}</Text>
        </Pressable>
      )}
      <Text style={ui.h1} accessibilityRole="header">
        {title}
      </Text>
    </View>
  )
}

export function Banner({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { backgroundColor, borderColor, color } = TONES[tone]
  return (
    <View style={[styles.banner, { backgroundColor, borderColor }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={[ui.body, { color, fontWeight: '600' }]}>{children}</Text>
    </View>
  )
}

export function Badge({ tone, text }: { tone: Tone; text: string }) {
  const { backgroundColor, borderColor, color } = TONES[tone]
  return (
    <View style={[styles.badge, { backgroundColor, borderColor }]}>
      <Text style={{ color, fontSize: 16, fontWeight: '700' }}>{text}</Text>
    </View>
  )
}

// While there is nothing to show yet: a wheel, or what went wrong with a button to try again.
export function Loading({ error, onAgain }: { error: unknown; onAgain: () => void }) {
  const { t } = useI18n()
  if (!error) return <ActivityIndicator size="large" color={colors.blue} style={{ marginVertical: 40 }} />
  return (
    <View style={{ gap: 12 }}>
      <Banner tone="red">{errorText(t, error, 'err.load')}</Banner>
      <BigButton title={t('common.again')} kind="outline" onPress={onAgain} />
    </View>
  )
}

const styles = StyleSheet.create({
  header: { gap: 4 },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 16 },
  backText: { color: colors.blue, fontSize: 18, fontWeight: '600' },
  banner: { borderWidth: 1, borderRadius: 12, padding: 14 },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
})
