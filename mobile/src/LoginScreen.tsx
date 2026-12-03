// The login screen: email, password, keep me logged in, fast login, forgot password.
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { ui } from './ui'

type Props = {
  onLogin: (email: string, password: string, keep: boolean) => Promise<string | null>
  onFastLogin: () => Promise<string | null>
  onForgot: () => void
}

type Errors = { email?: string; password?: string; form?: string }

export default function LoginScreen({ onLogin, onFastLogin, onForgot }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [keep, setKeep] = useState(true)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState<'no' | 'password' | 'fast'>('no')

  async function submit() {
    if (busy !== 'no') return
    const next: Errors = {}
    if (!email.trim()) next.email = 'Имэйлээ оруулна уу'
    else if (!email.includes('@')) next.email = 'Имэйл хаяг буруу байна'
    if (!password) next.password = 'Нууц үгээ оруулна уу'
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
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
        <Text style={ui.title} accessibilityRole="header">
          Нэвтрэх
        </Text>

        {errors.form ? (
          <View style={ui.alert} accessibilityRole="alert">
            <Text style={ui.alertText}>{errors.form}</Text>
          </View>
        ) : null}

        <View>
          <Text style={ui.label}>Имэйл</Text>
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
            accessibilityLabel="Имэйл"
          />
          {errors.email ? <Text style={ui.fieldError}>{errors.email}</Text> : null}
        </View>

        <View>
          <Text style={ui.label}>Нууц үг</Text>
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
              accessibilityLabel="Нууц үг"
            />
            <Pressable
              style={ui.pwToggle}
              onPress={() => setShowPw((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showPw ? 'Нууц үгийг нуух' : 'Нууц үгийг харуулах'}
              hitSlop={6}
            >
              <Text style={ui.pwToggleText}>{showPw ? 'Нуух' : 'Харуулах'}</Text>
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
          <Text style={ui.checkText}>Намайг сана</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [ui.btn, ui.btnPrimary, (pressed || busy === 'password') && ui.dim]}
          onPress={submit}
          disabled={busy !== 'no'}
          accessibilityRole="button"
        >
          <Text style={ui.btnPrimaryText}>{busy === 'password' ? 'Нэвтэрч байна…' : 'Нэвтрэх'}</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [ui.btn, ui.btnOutline, (pressed || busy === 'fast') && ui.dim]}
          onPress={fast}
          disabled={busy !== 'no'}
          accessibilityRole="button"
        >
          <Text style={ui.btnOutlineText}>{busy === 'fast' ? 'Нэвтэрч байна…' : 'Хурдан нэвтрэх'}</Text>
        </Pressable>

        <Pressable style={ui.link} onPress={onForgot} accessibilityRole="link">
          <Text style={ui.linkText}>Нууц үгээ мартсан уу?</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
