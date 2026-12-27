// МН / EN
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useI18n, type Lang } from '../i18n'
import { colors } from '../ui'

const LANGS: { lang: Lang; short: string; name: string }[] = [
  { lang: 'mn', short: 'МН', name: 'Монгол' },
  { lang: 'en', short: 'EN', name: 'English' },
]

export default function LangSwitch() {
  const { lang, setLang } = useI18n()
  return (
    <View style={styles.box}>
      {LANGS.map((l) => (
        <Pressable
          key={l.lang}
          style={[styles.side, l.lang === lang && styles.on]}
          onPress={() => setLang(l.lang)}
          accessibilityRole="button"
          accessibilityLabel={l.name}
          accessibilityState={{ selected: l.lang === lang }}
        >
          <Text style={[styles.text, l.lang === lang && styles.textOn]}>{l.short}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', borderWidth: 2, borderColor: colors.blue, borderRadius: 12, overflow: 'hidden', alignSelf: 'flex-end' },
  side: { minWidth: 52, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  on: { backgroundColor: colors.blue },
  text: { fontSize: 17, fontWeight: '700', color: colors.blue },
  textOn: { color: colors.white },
})
