// The camera that reads one code and closes. Used by Sell (barcodes) and Returns (the QR code of a receipt).
import { useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera'
import { useI18n } from '../i18n'
import { colors, ui } from '../ui'
import { Banner } from './Blocks'
import CameraAccess from './CameraAccess'
import Sheet from './Sheet'

export const BARCODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14', 'qr']
export const QR_ONLY: BarcodeType[] = ['qr']

type Props = { visible: boolean; title: string; hint: string; types: BarcodeType[]; onScan: (code: string) => void; onClose: () => void }

export default function ScanModal({ visible, title, onClose, ...rest }: Props) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {visible && <Scanner {...rest} />}
    </Sheet>
  )
}

function Scanner({ hint, types, onScan }: Pick<Props, 'hint' | 'types' | 'onScan'>) {
  const { t } = useI18n()
  const [permission, , look] = useCameraPermissions()
  const [failed, setFailed] = useState(false)
  const found = useRef(false) // the camera reports the same code many times: only the first one counts

  if (!permission) return null
  if (!permission.granted) {
    return (
      <View style={{ padding: 16 }}>
        <CameraAccess onAllowed={look} />
      </View>
    )
  }
  if (failed) {
    return (
      <View style={{ padding: 16 }}>
        <Banner tone="red">{t('cam.failed')}</Banner>
      </View>
    )
  }
  return (
    <View style={styles.camera}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: types }}
        onMountError={() => setFailed(true)}
        onBarcodeScanned={({ data }) => {
          const code = data.trim()
          if (found.current || !code) return
          found.current = true
          onScan(code)
        }}
      />
      <View style={styles.frame} pointerEvents="none" />
      <View style={styles.hint} pointerEvents="none">
        <Text style={[ui.body, { color: colors.white, textAlign: 'center' }]}>{hint}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  camera: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  frame: { width: '78%', aspectRatio: 1.25, borderWidth: 4, borderColor: colors.white, borderRadius: 20 },
  hint: { position: 'absolute', bottom: 24, left: 16, right: 16, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 12, padding: 12 },
})
