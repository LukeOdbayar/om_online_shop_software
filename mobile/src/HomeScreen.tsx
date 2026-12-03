// Home screen after login. For now it only says hello and has a log out button.
import { Pressable, ScrollView, Text } from 'react-native'
import { ui } from './ui'

export default function HomeScreen({ name, onLogout }: { name: string; onLogout: () => void }) {
  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={ui.title} accessibilityRole="header">
        Тавтай морил, {name}
      </Text>
      <Pressable
        style={({ pressed }) => [ui.btn, ui.btnOutline, pressed && ui.dim]}
        onPress={onLogout}
        accessibilityRole="button"
      >
        <Text style={ui.btnOutlineText}>Гарах</Text>
      </Pressable>
    </ScrollView>
  )
}
