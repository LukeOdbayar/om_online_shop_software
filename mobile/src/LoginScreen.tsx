// The login screen: email, password, keep me logged in, fast login, forgot password.
import { useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import LangSwitch from './components/LangSwitch'
import { useI18n } from './i18n'
import { ui } from './ui'

type Props = {
  onLogin: (email: string, password: string, keep: boolean) => Promise<string | null>
  onFastLogin: () => Promise<string | null>
  onForgot: () => void
}

type Errors = { email?: string; password?: string; form?: string }

export default function LoginScreen({ onLogin, onFastLogin, onForgot }: Props) {
  const { t } = useI18n()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [keep, setKeep] = useState(true)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState<'no' | 'password' | 'fast'>('no')

  async function submit() {
    if (busy !== 'no') return
    const next: Errors = {}
    if (!email.trim()) next.email = t('login.err.email')
    else if (!email.includes('@')) next.email = t('login.err.emailWrong')
    if (!password) next.password = t('login.err.password')
    setErrors(next)
    if (next.email || next.password) return

    setBusy('password')
    const error = await onLogin(email.trim(), password, keep)
    setBusy('no')
    if (error) setErrors({ form: error })
  }

  async function fast() {
    if (busy !== 'no') return
    setErrors({})
    setBusy('fast')
    const error = await onFastLogin()
    setBusy('no')
    if (error) setErrors({ form: error })
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
        <LangSwitch />
        <Text style={ui.title} accessibilityRole="header">
          {t('login.title')}
        </Text>

        {errors.form ? (
          <View style={ui.alert} accessibilityRole="alert">
            <Text style={ui.alertText}>{errors.form}</Text>
          </View>
        ) : null}

        <View>
          <Text style={ui.label}>{t('login.email')}</Text>
          <TextInput
            style={[ui.input, errors.email ? ui.bad : null]}
            value={email}
            onChangeText={(v) => {
              setEmail(v)
              setErrors({})
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="username"
            returnKeyType="next"
            accessibilityLabel={t('login.email')}
          />
          {errors.email ? <Text style={ui.fieldError}>{errors.email}</Text> : null}
        </View>

        <View>
          <Text style={ui.label}>{t('login.password')}</Text>
          <View style={[ui.pwRow, errors.password ? ui.bad : null]}>
            <TextInput
              style={ui.pwInput}
              value={password}
              onChangeText={(v) => {
                setPassword(v)
                setErrors({})
              }}
              secureTextEntry={!showPw}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              accessibilityLabel={t('login.password')}
            />
            <Pressable
              style={ui.pwToggle}
              onPress={() => setShowPw((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={t(showPw ? 'login.hidePassword' : 'login.showPassword')}
              hitSlop={6}
            >
              <Text style={ui.pwToggleText}>{t(showPw ? 'login.hide' : 'login.show')}</Text>
            </Pressable>
          </View>
          {errors.password ? <Text style={ui.fieldError}>{errors.password}</Text> : null}
        </View>

        <Pressable
          style={ui.checkRow}
          onPress={() => setKeep((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: keep }}
        >
          <View style={[ui.box, keep ? ui.boxOn : null]}>
            {keep ? <Text style={ui.tick}>✓</Text> : null}
          </View>
          <Text style={ui.checkText}>{t('login.keep')}</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [ui.btn, ui.btnPrimary, (pressed || busy === 'password') && ui.dim]}
          onPress={submit}
          disabled={busy !== 'no'}
          accessibilityRole="button"
        >
          <Text style={ui.btnPrimaryText}>{t(busy === 'password' ? 'login.busy' : 'login.title')}</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [ui.btn, ui.btnOutline, (pressed || busy === 'fast') && ui.dim]}
          onPress={fast}
          disabled={busy !== 'no'}
          accessibilityRole="button"
        >
          <Text style={ui.btnOutlineText}>{t(busy === 'fast' ? 'login.busy' : 'login.fast')}</Text>
        </Pressable>

        <Pressable style={ui.link} onPress={onForgot} accessibilityRole="link">
          <Text style={ui.linkText}>{t('login.forgot')}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
