import { Pressable, ScrollView, Text } from 'react-native'
import { ui } from './ui'

export default function ForgotScreen({ onBack }: { onBack: () => void }) {
  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={ui.title} accessibilityRole="header">
        Нууц үгээ мартсан уу?
      </Text>
      <Text style={ui.text}>Дэлгүүрийн эзэнд хандана уу. Тэр танд шинэ нууц үг өгнө.</Text>
      <Pressable
        style={({ pressed }) => [ui.btn, ui.btnOutline, pressed && ui.dim]}
        onPress={onBack}
        accessibilityRole="button"
      >
        <Text style={ui.btnOutlineText}>Нэвтрэх рүү буцах</Text>
      </Pressable>
    </ScrollView>
  )
}
