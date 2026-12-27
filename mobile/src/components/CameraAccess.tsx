// Asks for the camera in the person's own language, before the phone's own question comes.
import { useCallback, useEffect, useRef } from 'react'
import { AppState, Linking, Text, View } from 'react-native'
import { useCameraPermissions } from 'expo-camera'
import { useI18n } from '../i18n'
import { ui } from '../ui'
import BigButton from './BigButton'

export default function CameraAccess({ onAllowed }: { onAllowed: () => void }) {
  const { t } = useI18n()
  const [permission, ask, look] = useCameraPermissions()
  const told = useRef(false) // "allowed" can be noticed in two ways at once: say it only one time

  const check = useCallback(
    (granted: boolean) => {
      if (!granted || told.current) return
      told.current = true
      onAllowed()
    },
    [onAllowed],
  )

  // Coming back from the phone settings: maybe it is allowed now.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state === 'active') check((await look()).granted)
    })
    return () => sub.remove()
  }, [look, check])

  const blocked = permission !== null && !permission.granted && !permission.canAskAgain
  return (
    <View style={ui.card}>
      <Text style={ui.body}>{t(blocked ? 'cam.blocked' : 'cam.why')}</Text>
      <BigButton
        title={t(blocked ? 'cam.settings' : 'cam.allow')}
        onPress={async () => {
          if (blocked) await Linking.openSettings().catch(() => {})
          else check((await ask()).granted)
        }}
      />
    </View>
  )
}
