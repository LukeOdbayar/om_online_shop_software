// Choose a part from the shop for a job. Tap = one more of it.
import { useState } from 'react'
import { FlatList, Pressable, Text, TextInput, View } from 'react-native'
import { api } from '../api'
import { useI18n } from '../i18n'
import { colors, ui } from '../ui'
import { useLoad } from '../useLoad'
import { Loading } from './Blocks'
import Money from './Money'
import Sheet from './Sheet'

type Props = { visible: boolean; inJob: (productId: string) => number; onClose: () => void; onChoose: (productId: string, qty: number) => void }

export default function PartPicker({ visible, inJob, onClose, onChoose }: Props) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const { data: products, error, reload } = useLoad(api.shopProducts, visible)
  const q = search.trim().toLowerCase()
  const shown = (products ?? []).filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q))

  return (
    <Sheet visible={visible} title={t('job.partsAdd')} onClose={onClose}>
      <View style={{ paddingHorizontal: 16 }}>
        <TextInput
          style={ui.input}
          value={search}
          onChangeText={setSearch}
          placeholder={t('sell.search')}
          placeholderTextColor={colors.border}
          accessibilityLabel={t('sell.search')}
          autoCorrect={false}
        />
      </View>
      <FlatList
        contentContainerStyle={{ padding: 16, gap: 10 }}
        keyboardShouldPersistTaps="handled"
        data={shown}
        keyExtractor={(p) => p.id}
        ListEmptyComponent={products ? <Text style={ui.body}>{t('sell.none')}</Text> : <Loading error={error} onAgain={reload} />}
        renderItem={({ item: p }) => {
          const left = p.stock - inJob(p.id)
          const why = p.stock <= 0 ? t('sell.out') : p.price <= 0 ? t('sell.noPrice') : ''
          const off = why !== '' || left <= 0
          return (
            <Pressable
              style={({ pressed }) => [ui.card, ui.row, off && ui.off, pressed && ui.dim]}
              disabled={off}
              onPress={() => {
                setSearch('')
                onChoose(p.id, inJob(p.id) + 1)
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
            >
              <View style={ui.grow}>
                <Text style={ui.strong}>{p.name}</Text>
                <Text style={ui.note}>{why || t('sell.left', { n: Math.max(0, left) })}</Text>
              </View>
              {p.price > 0 && <Money value={p.price} />}
            </Pressable>
          )
        }}
      />
    </Sheet>
  )
}
