import { Pressable, ScrollView, Text } from 'react-native'
import { useI18n } from './i18n'
import { ui } from './ui'

export default function ForgotScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n()
  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={ui.title} accessibilityRole="header">
        {t('login.forgot')}
      </Text>
      <Text style={ui.text}>{t('login.forgotText')}</Text>
      <Pressable
        style={({ pressed }) => [ui.btn, ui.btnOutline, pressed && ui.dim]}
        onPress={onBack}
        accessibilityRole="button"
      >
        <Text style={ui.btnOutlineText}>{t('login.back')}</Text>
      </Pressable>
    </ScrollView>
  )
}
