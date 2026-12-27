// The app after login: the four tabs at the bottom. A tab the person has no permission for is not there.
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Me } from './api'
import HomeScreen from './HomeScreen'
import { useI18n, type Key } from './i18n'
import JobsScreen from './JobsScreen'
import ReturnsScreen from './ReturnsScreen'
import SellScreen from './SellScreen'
import { colors, ui } from './ui'

export type Tab = 'home' | 'sell' | 'jobs' | 'returns'

// What every tab gets. active = it is the one on the screen.
// setBack says what the phone's Back button must do inside the tab, or null when it has nowhere to go back to.
export type TabProps = { active: boolean; setBack: (back: (() => void) | null) => void }

const TABS: { id: Tab; label: Key; icon: string; needs: string[] }[] = [
  { id: 'home', label: 'tab.home', icon: '🏠', needs: [] },
  { id: 'sell', label: 'tab.sell', icon: '🛒', needs: ['products:read', 'sales:write'] },
  { id: 'jobs', label: 'tab.jobs', icon: '🔧', needs: ['services:read', 'services:work'] },
  { id: 'returns', label: 'tab.returns', icon: '📦', needs: ['returns:write'] },
]

export default function Tabs({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const { t } = useI18n()
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<Tab>('home')
  const [opened, setOpened] = useState<Tab[]>(['home']) // a tab stays as it was when you come back to it
  const [jobId, setJobId] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const backs = useRef<Partial<Record<Tab, (() => void) | null>>>({})

  const tabs = TABS.filter((x) => x.needs.every((p) => me.permissions.includes(p)))
  const has = (id: Tab) => tabs.some((x) => x.id === id)

  const go = useCallback((to: Tab) => {
    Keyboard.dismiss()
    setOpened((list) => (list.includes(to) ? list : [...list, to]))
    setTab(to)
  }, [])

  function openJob(id: string) {
    setJobId(id)
    go('jobs')
  }

  // The phone's Back button: first inside the tab, then to Home, then out of the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const back = backs.current[tab]
      if (back) back()
      else if (tab !== 'home') go('home')
      else return false
      return true
    })
    return () => sub.remove()
  }, [tab, go])

  // The tabs make room for the keyboard.
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))]
    return () => subs.forEach((s) => s.remove())
  }, [])

  const props = (id: Tab): TabProps => ({
    active: tab === id,
    setBack: (back) => {
      backs.current[id] = back
    },
  })

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.page, paddingTop: insets.top }}>
      {tabs
        .filter((x) => opened.includes(x.id))
        .map(({ id }) => (
          <View key={id} style={tab === id ? styles.shown : styles.hidden}>
            {id === 'home' && (
              <HomeScreen
                {...props(id)}
                me={me}
                onSell={has('sell') ? () => go('sell') : undefined}
                onTakeIn={has('returns') ? () => go('returns') : undefined}
                onJob={has('jobs') ? openJob : undefined}
                onLogout={onLogout}
              />
            )}
            {id === 'sell' && <SellScreen {...props(id)} canCustomers={me.permissions.includes('customers:read')} />}
            {id === 'jobs' && <JobsScreen {...props(id)} jobId={jobId} onJob={setJobId} />}
            {id === 'returns' && <ReturnsScreen {...props(id)} />}
          </View>
        ))}

      {!typing && (
        <View style={[styles.bar, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
          {tabs.map((x) => (
            <Pressable
              key={x.id}
              style={({ pressed }) => [styles.tab, pressed && ui.dim]}
              onPress={() => go(x.id)}
              accessibilityRole="tab"
              accessibilityLabel={t(x.label)}
              accessibilityState={{ selected: tab === x.id }}
            >
              <View style={[styles.icon, tab === x.id && styles.iconOn]}>
                <Text style={{ fontSize: 22 }}>{x.icon}</Text>
              </View>
              <Text style={[styles.label, tab === x.id && styles.labelOn]}>{t(x.label)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  shown: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line },
  tab: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: 2 },
  icon: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 2 },
  iconOn: { backgroundColor: '#DCE6FB' },
  label: { fontSize: 15, fontWeight: '600', color: colors.muted },
  labelOn: { color: colors.blue, fontWeight: '700' },
})
