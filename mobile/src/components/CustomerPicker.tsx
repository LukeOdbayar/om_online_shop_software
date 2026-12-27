// Who buys? A walk-in, or someone from the customer list.
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { api, type Customer } from '../api'
import { formatMoney } from '../format'
import { useI18n } from '../i18n'
import { colors, ui } from '../ui'
import { useSearch } from '../useSearch'
import { Loading } from './Blocks'
import BigButton from './BigButton'
import Sheet from './Sheet'

type Props = { visible: boolean; onClose: () => void; onChoose: (c: Customer | null) => void }

export default function CustomerPicker({ visible, onClose, onChoose }: Props) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const { items, error, again } = useSearch(api.customers, text, 0, visible)

  function choose(c: Customer | null) {
    setText('')
    onChoose(c)
  }

  return (
    <Sheet visible={visible} title={t('pay.choose')} onClose={onClose}>
      <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
        <BigButton title={t('common.walkin')} kind="outline" onPress={() => choose(null)} />
        <TextInput
          style={ui.input}
          value={text}
          onChangeText={setText}
          placeholder={t('pay.search')}
          placeholderTextColor={colors.border}
          accessibilityLabel={t('pay.search')}
          autoCorrect={false}
        />
        {(!items || error !== null) && <Loading error={error} onAgain={again} />}
        {items && error === null && items.length === 0 && <Text style={ui.body}>{t('pay.noCustomer')}</Text>}
        {error === null &&
          items?.slice(0, 50).map((c) => (
            <Pressable key={c.id} style={({ pressed }) => [ui.card, { gap: 2 }, pressed && ui.dim]} onPress={() => choose(c)} accessibilityRole="button">
              <Text style={ui.strong}>{c.name}</Text>
              <View style={ui.between}>
                <Text style={ui.note}>{c.phone}</Text>
                {c.owes > 0 && <Text style={[ui.note, { color: colors.yellow, fontWeight: '700' }]}>{t('pay.already', { m: formatMoney(c.owes) })}</Text>}
              </View>
            </Pressable>
          ))}
      </ScrollView>
    </Sheet>
  )
}
