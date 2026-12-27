// A full-screen window on top of the screen, with a title and "Close".
import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '../ui'
import { Header } from './Blocks'

type Props = { visible: boolean; title: string; onClose: () => void; children: ReactNode }

export default function Sheet({ visible, title, onClose, children }: Props) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.page, paddingTop: insets.top }}>
        <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <Header title={title} onBack={onClose} />
        </View>
        <View style={{ flex: 1, paddingBottom: insets.bottom }}>{children}</View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
