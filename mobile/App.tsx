// The app's start. Decides which screen to show and does the login work.
import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as LocalAuthentication from 'expo-local-authentication'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { api, ApiError, onSessionEnd, type Me, type TokenPair } from './src/api'
import { errorText, LangProvider, useI18n } from './src/i18n'
import { clearSession, loadSession, saveSession, setAccessToken } from './src/session'
import LoginScreen from './src/LoginScreen'
import ForgotScreen from './src/ForgotScreen'
import Tabs from './src/Tabs'
import { colors } from './src/ui'

type Screen = 'loading' | 'login' | 'forgot' | 'home'

export default function App() {
  return (
    <SafeAreaProvider>
      <LangProvider>
        <Main />
      </LangProvider>
    </SafeAreaProvider>
  )
}

function Main() {
  const { t } = useI18n()
  const [screen, setScreen] = useState<Screen>('loading')
  const [user, setUser] = useState<Me | null>(null)

  // Save the tokens, load the user, open the home screen.
  async function enter(t: TokenPair, keep: boolean) {
    await saveSession(t.refresh_token, keep)
    setAccessToken(t.access_token)
    setUser(await api.me(t.access_token))
    setScreen('home')
  }

  // The login has ended (for example: the owner ended all sessions).
  useEffect(() => {
    onSessionEnd(() => {
      setUser(null)
      setScreen('login')
    })
  }, [])

  // When the app opens: if "Keep me logged in" was ticked, go straight in.
  useEffect(() => {
    ;(async () => {
      const { token, keep } = await loadSession()
      if (token && keep) {
        try {
          await enter(await api.refresh(token), true)
          return
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await clearSession()
        }
      }
      setScreen('login')
    })()
  }, [])

  // Email + password. Returns an error message, or null when it worked.
  async function passwordLogin(email: string, password: string, keep: boolean) {
    try {
      await enter(await api.login(email, password), keep)
      return null
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return t('login.err.wrong')
      return errorText(t, e, 'login.err.failed')
    }
  }

  // Fingerprint (or Face ID). Uses the login saved from the last password login.
  async function fastLogin() {
    const { token, keep } = await loadSession()
    if (!token) return t('login.err.first')

    const hasSensor = await LocalAuthentication.hasHardwareAsync()
    const hasFinger = await LocalAuthentication.isEnrolledAsync()
    if (!hasSensor || !hasFinger) return t('login.err.noFinger')

    const check = await LocalAuthentication.authenticateAsync({
      promptMessage: t('login.finger'),
      cancelLabel: t('common.close'),
    })
    if (!check.success) return null // cancelled, no message needed

    try {
      await enter(await api.refresh(token), keep)
      return null
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearSession()
        return t('login.err.again')
      }
      return errorText(t, e, 'login.err.failed')
    }
  }

  async function logout() {
    const { token } = await loadSession()
    if (token) await api.logout(token).catch(() => {}) // tell Go to cancel the token
    await clearSession()
    setUser(null)
    setScreen('login')
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <StatusBar style="dark" />
      {screen === 'loading' && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.blue} />
        </View>
      )}
      {screen === 'login' && (
        <LoginScreen onLogin={passwordLogin} onFastLogin={fastLogin} onForgot={() => setScreen('forgot')} />
      )}
      {screen === 'forgot' && <ForgotScreen onBack={() => setScreen('login')} />}
      {screen === 'home' && user && <Tabs me={user} onLogout={logout} />}
    </View>
  )
}
