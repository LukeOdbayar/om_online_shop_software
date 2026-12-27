// Taking the money: the lines, who buys, how they pay.
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { api, wasRefused, type Customer, type NewSale, type PayMethod, type Product, type SaleDone } from './api'
import { Banner, Header } from './components/Blocks'
import BigButton from './components/BigButton'
import CustomerPicker from './components/CustomerPicker'
import MethodButtons from './components/MethodButtons'
import Money, { MoneyInput } from './components/Money'
import { formatMoney, group } from './format'
import { errorText, useI18n } from './i18n'
import type { CartLine } from './SellScreen'
import { ui } from './ui'

type Props = {
  lines: CartLine[]
  total: number
  locked: boolean // it was sent and there is no answer yet: it can only be sent again, not changed
  canCustomers: boolean
  onLess: (p: Product) => void
  onBack: () => void
  onSend: (lines: CartLine[]) => void // from now on it is locked
  onRefused: () => void // the server said no: maybe the stock changed
  onDone: (sale: SaleDone) => void
}

export default function PayScreen({ lines, total, locked, canCustomers, onLess, onBack, onSend, onRefused, onDone }: Props) {
  const { t } = useI18n()
  const [customer, setCustomer] = useState<Customer | null>(null) // null = walk-in
  const [choosing, setChoosing] = useState(false)
  const [method, setMethod] = useState<PayMethod>('cash')
  const [typed, setTyped] = useState<number | null>(null) // null = exactly the total
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Goes with the sale on every try, so the server saves it only once. A changed cart is a new sale.
  const [clientKey, setClientKey] = useState(randomUUID)
  const lost = locked && !busy // the answer never came

  // A walk-in customer pays by card or transfer always exactly the total, so there is nothing to type.
  const asksAmount = method === 'cash' || customer !== null
  const paid = asksAmount && typed !== null ? typed : total
  const change = paid - total
  const problem = change > 0 && method !== 'cash' ? t('err.too_much') : change < 0 && !customer ? t('err.walkin_must_pay') : ''

  async function finish() {
    const sale: NewSale = {
      customer_id: customer?.id ?? null,
      method,
      paid,
      items: lines.map(({ product: p, qty }) => ({ product_id: p.id, name: p.name, qty, price: p.sell_price })),
    }
    setError('')
    setBusy(true)
    onSend(lines)
    try {
      onDone(await api.createSale(sale, clientKey))
    } catch (e) {
      if (wasRefused(e)) {
        setError(errorText(t, e))
        onRefused()
      }
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Header title={t('pay.title')} onBack={locked ? undefined : onBack} />

      <View style={ui.card}>
        {lines.map(({ product: p, qty }, i) => (
          <View key={p.id} style={[ui.row, i > 0 && ui.split]}>
            <View style={ui.grow}>
              <Text style={ui.strong}>{p.name}</Text>
              <Text style={ui.note}>
                {qty} × {formatMoney(p.sell_price)}
              </Text>
            </View>
            <Money value={qty * p.sell_price} />
            <Pressable
              style={({ pressed }) => [ui.square, locked && ui.off, pressed && ui.dim]}
              disabled={locked}
              onPress={() => {
                setClientKey(randomUUID())
                onLess(p)
              }}
              accessibilityRole="button"
              accessibilityLabel={t('pay.less', { name: p.name })}
            >
              <Text style={ui.squareText}>−</Text>
            </Pressable>
          </View>
        ))}
        <View style={[ui.between, ui.split]}>
          <Text style={ui.h2}>{t('common.total')}</Text>
          <Money value={total} style={styles.total} />
        </View>
      </View>

      <View style={ui.card}>
        <Text style={ui.note}>{t('pay.customer')}</Text>
        <Text style={ui.strong}>{customer ? `${customer.name} · ${customer.phone}` : t('common.walkin')}</Text>
        {customer && customer.owes > 0 && <Banner tone="yellow">{t('pay.already', { m: formatMoney(customer.owes) })}</Banner>}
        {canCustomers && <BigButton title={t(customer ? 'pay.change' : 'pay.choose')} label={t('pay.choose')} kind="outline" disabled={locked} onPress={() => setChoosing(true)} />}
      </View>

      <View style={ui.card}>
        <Text style={ui.h2}>{t('pay.how')}</Text>
        <MethodButtons value={method} onChange={setMethod} disabled={locked} />
        {asksAmount && (
          <View>
            <Text style={ui.label}>{t(method === 'cash' ? 'pay.received' : 'pay.now')}</Text>
            <MoneyInput value={typed} onChange={setTyped} placeholder={group(total)} editable={!locked} accessibilityLabel={t(method === 'cash' ? 'pay.received' : 'pay.now')} />
          </View>
        )}
        {problem !== '' && <Banner tone="red">{problem}</Banner>}
        {problem === '' && change > 0 && <Banner tone="green">{t('pay.give', { m: formatMoney(change) })}</Banner>}
        {problem === '' && change < 0 && <Banner tone="yellow">{t('pay.willOwe', { m: formatMoney(-change) })}</Banner>}
      </View>

      {error !== '' && <Banner tone="red">{error}</Banner>}
      {lost && <Banner tone="yellow">{t('pay.lost')}</Banner>}
      <BigButton title={t(lost ? 'pay.again' : 'pay.finish')} kind="green" busy={busy} disabled={problem !== ''} onPress={finish} style={{ minHeight: 68 }} />

      <CustomerPicker
        visible={choosing}
        onClose={() => setChoosing(false)}
        onChoose={(c) => {
          setCustomer(c)
          setChoosing(false)
        }}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({ total: { fontSize: 26, lineHeight: 34 } })
