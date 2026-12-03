// The app's start. Decides which screen to show and does the login work.
import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as LocalAuthentication from 'expo-local-authentication'
import { api, ApiError, type Me, type TokenPair } from './src/api'
import { clearSession, loadSession, saveSession, setAccessToken } from './src/session'
import LoginScreen from './src/LoginScreen'
import ForgotScreen from './src/ForgotScreen'
import HomeScreen from './src/HomeScreen'
import { colors } from './src/ui'

type Screen = 'loading' | 'login' | 'forgot' | 'home'

const NO_SERVER = 'Сервертэй холбогдож чадсангүй. Интернэтээ шалгаад дахин оролдоно уу.'

export default function App() {
  const [screen, setScreen] = useState<Screen>('loading')
  const [user, setUser] = useState<Me | null>(null)

  // Save the tokens, load the user, open the home screen.
  async function enter(t: TokenPair, keep: boolean) {
    await saveSession(t.refresh_token, keep)
    setAccessToken(t.access_token)
    setUser(await api.me(t.access_token))
    setScreen('home')
  }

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
      if (e instanceof ApiError && e.status === 401) return 'Имэйл эсвэл нууц үг буруу байна'
      return NO_SERVER
    }
  }

  // Fingerprint (or Face ID). Uses the login saved from the last password login.
  async function fastLogin() {
    const { token, keep } = await loadSession()
    if (!token) return 'Эхлээд нууц үгээрээ нэг удаа нэвтэрнэ үү'

    const hasSensor = await LocalAuthentication.hasHardwareAsync()
    const hasFinger = await LocalAuthentication.isEnrolledAsync()
    if (!hasSensor || !hasFinger) return 'Энэ утсанд хурууны хээ тохируулаагүй байна'

    const check = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Хурууны хээгээ уншуулна уу',
      cancelLabel: 'Болих',
    })
    if (!check.success) return null // cancelled, no message needed

    try {
      await enter(await api.refresh(token), keep)
      return null
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearSession()
        return 'Нууц үгээрээ дахин нэвтэрнэ үү'
      }
      return NO_SERVER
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
      {screen === 'home' && <HomeScreen name={user?.name ?? ''} onLogout={logout} />}
    </View>
  )
}
