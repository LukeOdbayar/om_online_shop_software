// The till: tap or scan products, then pay. It uses the same "create sale" as the website.
import { useEffect, useState } from 'react'
import { FlatList, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { api, type Product, type SaleDone } from './api'
import { Banner, Header, Loading } from './components/Blocks'
import BigButton from './components/BigButton'
import Money from './components/Money'
import ScanModal, { BARCODES } from './components/ScanModal'
import { formatMoney } from './format'
import { errorText, useI18n } from './i18n'
import PayScreen from './PayScreen'
import type { TabProps } from './Tabs'
import { colors, ui } from './ui'
import { useLoad } from './useLoad'
import { receiptText, type Tone } from './words'

export type CartLine = { product: Product; qty: number }

// Phones don't agree about American barcodes: the same one is read with or without a 0 in front.
function sameBarcodes(code: string) {
  if (/^0\d{12}$/.test(code)) return [code, code.slice(1)]
  return /^\d{12}$/.test(code) ? [code, `0${code}`] : [code]
}

export default function SellScreen({ active, setBack, canCustomers }: TabProps & { canCustomers: boolean }) {
  const { t, lang } = useI18n()
  const { data: products, setData: setProducts, error, busy, reload } = useLoad(api.products, active)
  const [cart, setCart] = useState<Record<string, number>>({}) // product id → how many
  const [search, setSearch] = useState('')
  const [scanning, setScanning] = useState(false)
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null)
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState<SaleDone | null>(null)
  // The sale that was sent, until the server has answered. When the answer gets lost it must be sent again
  // exactly the same, or it could be sold twice. So it can't change, also when the stock goes down meanwhile.
  const [sent, setSent] = useState<CartLine[] | null>(null)

  useEffect(() => {
    setBack(done ? newSale : paying && !sent ? () => setPaying(false) : null)
  })

  // Never more than what is left: someone else may have sold some in the meantime.
  const lines: CartLine[] =
    sent ??
    (products ?? [])
      .filter((p) => cart[p.id] && p.sell_price > 0)
      .map((product) => ({ product, qty: Math.min(cart[product.id], product.stock_qty) }))
      .filter((l) => l.qty > 0)
  const empty = lines.length === 0
  useEffect(() => {
    if (empty) setPaying(false) // the last line was taken off
  }, [empty])

  const inCart = (p: Product) => lines.find((l) => l.product.id === p.id)?.qty ?? 0
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const total = lines.reduce((s, l) => s + l.qty * l.product.sell_price, 0)

  // Why one more can't be added, or '' when it can.
  function whyNot(p: Product) {
    if (p.stock_qty <= 0) return t('sell.out')
    if (p.sell_price <= 0) return t('sell.noPrice')
    return inCart(p) >= p.stock_qty ? t('sell.allIn') : ''
  }

  const change = (p: Product, by: number) => setCart((c) => ({ ...c, [p.id]: inCart(p) + by }))

  async function scanned(code: string) {
    setScanning(false)
    setMessage(null)
    try {
      let found: Product | null = null
      for (const barcode of sameBarcodes(code)) found ??= await api.productByBarcode(barcode)
      if (!found) return setMessage({ tone: 'red', text: t('sell.noBarcode') })
      const p = found
      // Also when it was added to the shop a minute ago
      setProducts((list) => (list?.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...(list ?? []), p]))
      const why = whyNot(p)
      if (why) return setMessage({ tone: 'yellow', text: `${p.name}: ${why}` })
      change(p, 1)
      setMessage({ tone: 'green', text: t('sell.added', { name: p.name }) })
    } catch (e) {
      setMessage({ tone: 'red', text: errorText(t, e, 'err.load') })
    }
  }

  function newSale() {
    setDone(null)
    setPaying(false)
    setSearch('')
    setMessage(null)
    reload()
  }

  if (done) {
    return (
      <View style={[ui.page, { justifyContent: 'center' }]}>
        <Banner tone="green">{t('pay.done', { code: done.sale.code })}</Banner>
        <View style={[ui.card, { alignItems: 'center' }]}>
          <Text style={ui.note}>{t('common.total')}</Text>
          <Money value={done.sale.total} style={{ fontSize: 34, lineHeight: 42 }} />
          {done.change > 0 && <Text style={[ui.h2, { color: colors.green }]}>{t('pay.give', { m: formatMoney(done.change) })}</Text>}
          {done.sale.owes > 0 && <Text style={[ui.h2, { color: colors.yellow }]}>{t('pay.willOwe', { m: formatMoney(done.sale.owes) })}</Text>}
        </View>
        <BigButton title={t('pay.send')} onPress={() => Share.share({ message: receiptText(done, t, lang) }).catch(() => {})} />
        <BigButton title={t('home.newSale')} kind="green" onPress={newSale} />
      </View>
    )
  }

  if (paying && !empty) {
    return (
      <PayScreen
        lines={lines}
        total={total}
        locked={sent !== null}
        canCustomers={canCustomers}
        onLess={(p) => change(p, -1)}
        onBack={() => setPaying(false)}
        onSend={setSent}
        onRefused={() => {
          setSent(null)
          reload()
        }}
        onDone={(sale) => {
          setCart({})
          setSent(null)
          setDone(sale)
        }}
      />
    )
  }

  const q = search.trim().toLowerCase()
  const shown = (products ?? []).filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q) || p.barcode?.toLowerCase() === q)

  return (
    <View style={ui.grow}>
      <View style={styles.top}>
        <Header title={t('sell.title')} />
        <View style={ui.row}>
          <TextInput
            style={[ui.input, ui.grow]}
            value={search}
            onChangeText={(text) => {
              setSearch(text)
              setMessage(null)
            }}
            placeholder={t('sell.search')}
            placeholderTextColor={colors.border}
            accessibilityLabel={t('sell.search')}
            autoCorrect={false}
          />
          <BigButton title={t('sell.scan')} label={t('sell.scanTitle')} onPress={() => setScanning(true)} style={{ paddingHorizontal: 16 }} />
        </View>
        {message && <Banner tone={message.tone}>{message.text}</Banner>}
      </View>

      <FlatList
        style={ui.grow}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        keyboardShouldPersistTaps="handled"
        data={shown}
        extraData={cart}
        keyExtractor={(p) => p.id}
        refreshing={busy && products !== null}
        onRefresh={reload}
        ListHeaderComponent={products && error !== null ? <Banner tone="red">{errorText(t, error, 'err.load')}</Banner> : undefined}
        ListEmptyComponent={products ? <Text style={ui.body}>{t('sell.none')}</Text> : <Loading error={error} onAgain={reload} />}
        renderItem={({ item: p }) => {
          const why = whyNot(p)
          const n = inCart(p)
          return (
            <Pressable
              style={({ pressed }) => [ui.card, styles.product, n > 0 && styles.chosen, why !== '' && n === 0 && ui.off, pressed && ui.dim]}
              disabled={why !== ''}
              onPress={() => {
                setMessage(null)
                change(p, 1)
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: why !== '' }}
            >
              <View style={ui.grow}>
                <Text style={ui.strong}>{p.name}</Text>
                <Text style={ui.note}>{why || t('sell.left', { n: p.stock_qty - n })}</Text>
                {n > 0 && <Text style={[ui.note, { color: colors.green, fontWeight: '700' }]}>{t('sell.inCart', { n })}</Text>}
              </View>
              {p.sell_price > 0 && <Money value={p.sell_price} />}
            </Pressable>
          )
        }}
      />

      {count > 0 && (
        <View style={styles.bottom}>
          <BigButton
            title={t('sell.clear')}
            kind="outline"
            style={{ paddingHorizontal: 14 }}
            onPress={() => {
              setCart({})
              setMessage(null)
            }}
          />
          <View style={ui.grow}>
            <Text style={ui.note}>{t('sell.items', { n: count })}</Text>
            <Money value={total} style={{ fontSize: 20 }} />
          </View>
          <BigButton title={t('sell.pay')} kind="green" onPress={() => setPaying(true)} />
        </View>
      )}

      <ScanModal visible={scanning} title={t('sell.scanTitle')} hint={t('sell.scanHint')} types={BARCODES} onScan={scanned} onClose={() => setScanning(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  top: { padding: 16, paddingBottom: 0, gap: 12 },
  product: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  chosen: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line },
})
