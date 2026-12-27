// "Take a photo": opens the camera, makes the photo smaller and hands it over.
import { useState } from 'react'
import { View } from 'react-native'
import { useCameraPermissions } from 'expo-camera'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { launchCameraAsync } from 'expo-image-picker'
import { errorText, useI18n } from '../i18n'
import { Banner } from './Blocks'
import BigButton from './BigButton'
import CameraAccess from './CameraAccess'

const LONGEST_SIDE = 1600
const QUALITY = 0.7

// The real size is known only after opening the photo: phones save it lying down with a note "turn me".
async function shrink(uri: string) {
  const photo = await ImageManipulator.manipulate(uri).renderAsync()
  const small =
    Math.max(photo.width, photo.height) > LONGEST_SIDE
      ? await ImageManipulator.manipulate(photo)
          .resize(photo.width > photo.height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE })
          .renderAsync()
      : photo
  return (await small.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY })).uri
}

// onPhoto gets the small photo. It may send it to the server: until that is done the button waits.
export default function PhotoButton({ onPhoto, disabled }: { onPhoto: (uri: string) => void | Promise<void>; disabled?: boolean }) {
  const { t } = useI18n()
  const [permission, , look] = useCameraPermissions()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function take() {
    setError('')
    setAsking(false)
    setBusy(true)
    try {
      const shot = await launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
      if (!shot.canceled) await onPhoto(await shrink(shot.assets[0].uri))
    } catch (e) {
      setError(errorText(t, e, 'err.photo'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: 12 }}>
      {error !== '' && <Banner tone="red">{error}</Banner>}
      {asking ? (
        <CameraAccess
          onAllowed={() => {
            look()
            take()
          }}
        />
      ) : (
        <BigButton
          title={t(busy ? 'cam.busy' : 'cam.take')}
          kind="outline"
          busy={busy}
          disabled={disabled}
          onPress={() => (permission?.granted ? take() : setAsking(true))}
        />
      )}
    </View>
  )
}
