// "Take in an item": find the sale, choose the item, say what is wrong. The owner decides the rest on the website.
import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native'
import { api, type FoundLine, type FoundSale, type ProblemType, type Ticket } from './api'
import { Banner, Header, Loading } from './components/Blocks'
import BigButton from './components/BigButton'
import PhotoButton from './components/PhotoButton'
import ScanModal, { QR_ONLY } from './components/ScanModal'
import { formatStamp } from './format'
import { errorText, useI18n, type Key } from './i18n'
import type { TabProps } from './Tabs'
import { colors, ui } from './ui'
import { useSearch } from './useSearch'
import { itemName, slipText, warrantyText } from './words'

// The API has its own list of reasons. The words of the button go into the ticket too, so nothing gets lost.
const PROBLEMS: { id: string; label: Key; type: ProblemType }[] = [
  { id: 'notWork', label: 'ret.p.notWork', type: 'no_power' },
  { id: 'broken', label: 'ret.p.broken', type: 'broken' },
  { id: 'wrong', label: 'ret.p.wrong', type: 'other' },
  { id: 'changed', label: 'ret.p.changed', type: 'other' },
  { id: 'other', label: 'ret.p.other', type: 'other' },
]

const empty = { problem: '', note: '', name: '', phone: '', photos: [] as string[] }

export default function ReturnsScreen({ setBack }: TabProps) {
  const { t, lang } = useI18n()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [scanning, setScanning] = useState(false)
  const [text, setText] = useState('')
  const [sale, setSale] = useState<FoundSale | null>(null)
  const [line, setLine] = useState<FoundLine | null>(null)
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [unsent, setUnsent] = useState<string[]>([]) // photos that did not arrive
  const page = useRef<ScrollViewInstance>(null)
  const { items: found, error: findError, again } = useSearch(api.findSales, text, 3)

  useEffect(() => {
    setBack(ticket ? startAgain : step > 1 ? goBack : null)
  })

  // Every step starts at the top of the page.
  useEffect(() => {
    page.current?.scrollTo({ y: 0, animated: false })
  }, [step, ticket])

  function goBack() {
    setError('')
    setStep(step === 3 ? 2 : 1)
  }

  function startAgain() {
    setStep(1)
    setText('')
    setSale(null)
    setLine(null)
    setForm(empty)
    setError('')
    setTicket(null)
    setUnsent([])
  }

  function choose(s: FoundSale) {
    const free = s.lines.filter((l) => l.free)
    setSale(s)
    setLine(free.length === 1 ? free[0] : null) // only one item: already chosen
    setForm(empty)
    setError('')
    setStep(2)
  }

  async function scanned(code: string) {
    setScanning(false)
    setError('')
    if (!/^S-\d+$/i.test(code)) return setError(t('ret.notReceipt'))
    setBusy(true)
    try {
      const s = await api.saleByCode(code)
      if (s) choose(s)
      else setError(t('ret.noSale'))
    } catch (e) {
      setError(errorText(t, e, 'err.load'))
    } finally {
      setBusy(false)
    }
  }

  async function sendPhotos(id: string, photos: string[]) {
    const failed: string[] = []
    for (const uri of photos) await api.sendReturnPhoto(id, uri).catch(() => failed.push(uri))
    setUnsent(failed)
  }

  async function save() {
    const problem = PROBLEMS.find((p) => p.id === form.problem)
    const note = form.note.trim()
    const phone = form.phone.replace(/\D/g, '')
    if (!sale || !line) return
    if (!problem) return setError(t('ret.err.problem'))
    if (problem.id === 'other' && !note) return setError(t('ret.err.note'))
    if (form.phone.trim() !== '' && phone.length !== 8) return setError(t('ret.err.phone'))
    setError('')
    setBusy(true)
    try {
      const saved = await api.takeIn({
        sale_item_id: line.id,
        customer_name: sale.customer ? '' : form.name.trim(),
        customer_phone: sale.customer ? '' : phone,
        problem_type: problem.type,
        problem: problem.id === 'other' ? note : [t(problem.label), note].filter(Boolean).join('. '),
      })
      await sendPhotos(saved.id, form.photos)
      setTicket(saved)
    } catch (e) {
      setError(errorText(t, e))
    } finally {
      setBusy(false)
    }
  }

  if (ticket) {
    return (
      <ScrollView ref={page} contentContainerStyle={[ui.page, { justifyContent: 'center' }]}>
        <Banner tone="green">{t('ret.done', { code: ticket.code })}</Banner>
        <View style={ui.card}>
          <Text style={ui.strong}>{itemName(ticket.item, t)}</Text>
          <Text style={ui.body}>{ticket.problem}</Text>
          <Text style={ui.note}>{warrantyText(ticket, t, lang)}</Text>
        </View>
        {unsent.length > 0 && (
          <>
            <Banner tone="yellow">{t('ret.photosLeft', { n: unsent.length })}</Banner>
            <BigButton
              title={t(busy ? 'ret.photosBusy' : 'ret.photosAgain')}
              busy={busy}
              onPress={async () => {
                setBusy(true)
                await sendPhotos(ticket.id, unsent)
                setBusy(false)
              }}
            />
          </>
        )}
        <BigButton title={t('ret.send')} kind={unsent.length > 0 ? 'outline' : 'primary'} onPress={() => Share.share({ message: slipText(ticket, t, lang) }).catch(() => {})} />
        <BigButton title={t('ret.another')} kind="outline" disabled={busy} onPress={startAgain} />
      </ScrollView>
    )
  }

  const errorBanner = error !== '' && <Banner tone="red">{error}</Banner>
  const underWarranty = line !== null && line.under_warranty
  const warrantyBanner = line && <Banner tone={underWarranty ? 'green' : 'yellow'}>{t(underWarranty ? 'ret.under' : 'ret.owner')}</Banner>

  return (
    <ScrollView ref={page} contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Header title={t('ret.title')} onBack={step > 1 && !busy ? goBack : undefined} />
      <Text style={ui.note}>{t('ret.step', { n: step })}</Text>

      {step === 1 && (
        <>
          {errorBanner}
          <BigButton title={t('ret.scan')} kind="green" busy={busy} style={{ minHeight: 88 }} onPress={() => setScanning(true)} />
          <Text style={[ui.note, { textAlign: 'center' }]}>{t('ret.or')}</Text>
          <View>
            <Text style={ui.label}>{t('ret.search')}</Text>
            <TextInput
              style={ui.input}
              value={text}
              onChangeText={(v) => {
                setText(v)
                setError('')
              }}
              accessibilityLabel={t('ret.search')}
              autoCorrect={false}
              autoCapitalize="characters"
            />
          </View>
          {text.trim().length < 3 ? (
            <Text style={ui.note}>{t('ret.searchNote')}</Text>
          ) : !found || findError !== null ? (
            <Loading error={findError} onAgain={again} />
          ) : found.length === 0 ? (
            <Text style={ui.body}>{t('ret.noneFound')}</Text>
          ) : (
            found.map((s) => (
              <Pressable key={s.id} style={({ pressed }) => [ui.card, { gap: 4 }, pressed && ui.dim]} onPress={() => choose(s)} accessibilityRole="button">
                <View style={ui.between}>
                  <Text style={ui.strong}>{s.code}</Text>
                  <Text style={ui.note}>{formatStamp(s.sold_at, lang)}</Text>
                </View>
                <Text style={ui.body}>{[s.customer || t('common.walkin'), s.phone].filter(Boolean).join(' · ')}</Text>
                <Text style={ui.note}>{s.lines.map((l) => itemName(l.name, t)).join(', ')}</Text>
              </Pressable>
            ))
          )}
        </>
      )}

      {step > 1 && sale && (
        <View style={[ui.card, { gap: 4 }]}>
          <View style={ui.between}>
            <Text style={ui.h2}>{sale.code}</Text>
            <Text style={ui.note}>{formatStamp(sale.sold_at, lang)}</Text>
          </View>
          <Text style={ui.body}>{[sale.customer || t('common.walkin'), sale.phone].filter(Boolean).join(' · ')}</Text>
          {sale.seller !== '' && <Text style={ui.note}>{t('ret.seller', { name: sale.seller })}</Text>}
          {step === 3 && line && <Text style={[ui.strong, ui.split]}>{itemName(line.name, t)}</Text>}
        </View>
      )}

      {step === 2 && sale && (
        <>
          <Text style={ui.h2}>{t('ret.which')}</Text>
          {sale.lines.map((l) => {
            const on = l.id === line?.id
            return (
              <Pressable
                key={l.id}
                style={[ui.card, ui.row, on && styles.on, !l.free && ui.off]}
                disabled={!l.free}
                onPress={() => setLine(l)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled: !l.free }}
              >
                <View style={[ui.box, styles.dot, on && ui.boxOn]}>{on && <Text style={ui.tick}>✓</Text>}</View>
                <View style={ui.grow}>
                  <Text style={ui.strong}>
                    {itemName(l.name, t)}
                    {l.qty > 1 && ` × ${l.qty}`}
                  </Text>
                  <Text style={[ui.note, l.under_warranty && { color: colors.green, fontWeight: '700' }]}>{l.free ? warrantyText(l, t, lang) : t('ret.taken')}</Text>
                </View>
              </Pressable>
            )
          })}
          {warrantyBanner}
          <BigButton title={t('common.next')} disabled={!line} onPress={() => setStep(3)} />
        </>
      )}

      {step === 3 && sale && (
        <>
          {warrantyBanner}
          <View style={ui.card}>
            <Text style={ui.h2}>{t('ret.what')}</Text>
            <View style={styles.chips}>
              {PROBLEMS.map((p) => {
                const on = p.id === form.problem
                return (
                  <Pressable
                    key={p.id}
                    style={[styles.chip, on && styles.chipOn]}
                    onPress={() => {
                      setForm({ ...form, problem: p.id })
                      setError('')
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <Text style={[styles.chipText, on && { color: colors.white }]}>{t(p.label)}</Text>
                  </Pressable>
                )
              })}
            </View>
            <View>
              <Text style={ui.label}>{t('ret.note')}</Text>
              <TextInput
                style={[ui.input, styles.noteBox]}
                multiline
                maxLength={800}
                value={form.note}
                onChangeText={(note) => setForm((f) => ({ ...f, note }))}
                accessibilityLabel={t('ret.note')}
              />
            </View>
          </View>

          {!sale.customer && (
            <View style={ui.card}>
              <Text style={ui.body}>{t('ret.whoNote')}</Text>
              <View>
                <Text style={ui.label}>{t('ret.phone')}</Text>
                <TextInput style={ui.input} keyboardType="phone-pad" maxLength={11} value={form.phone} onChangeText={(phone) => setForm((f) => ({ ...f, phone }))} accessibilityLabel={t('ret.phone')} />
              </View>
              <View>
                <Text style={ui.label}>{t('ret.name')}</Text>
                <TextInput style={ui.input} maxLength={200} value={form.name} onChangeText={(name) => setForm((f) => ({ ...f, name }))} accessibilityLabel={t('ret.name')} />
              </View>
            </View>
          )}

          <View style={ui.card}>
            <Text style={ui.h2}>{t('ret.photos')}</Text>
            <View style={styles.photos}>
              {form.photos.map((uri, i) => (
                <View key={uri}>
                  <Image source={{ uri }} style={styles.photo} accessibilityLabel={t('cam.photo', { n: i + 1 })} />
                  <Pressable
                    style={styles.remove}
                    disabled={busy}
                    onPress={() => setForm((f) => ({ ...f, photos: f.photos.filter((x) => x !== uri) }))}
                    accessibilityRole="button"
                    accessibilityLabel={t('cam.remove', { n: i + 1 })}
                  >
                    <Text style={{ color: colors.white, fontSize: 20, fontWeight: '700' }}>✕</Text>
                  </Pressable>
                </View>
              ))}
            </View>
            <PhotoButton disabled={busy} onPhoto={(uri) => setForm((f) => ({ ...f, photos: [...f.photos, uri] }))} />
          </View>

          {errorBanner}
          <BigButton title={t('ret.save')} kind="green" busy={busy} style={{ minHeight: 68 }} onPress={save} />
        </>
      )}

      <ScanModal visible={scanning} title={t('ret.scan')} hint={t('ret.scanHint')} types={QR_ONLY} onScan={scanned} onClose={() => setScanning(false)} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  on: { borderColor: colors.blue, borderWidth: 2 },
  dot: { width: 32, height: 32, borderRadius: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { minHeight: 52, borderRadius: 26, borderWidth: 2, borderColor: colors.border, paddingHorizontal: 18, justifyContent: 'center' },
  chipOn: { borderColor: colors.blue, backgroundColor: colors.blue },
  chipText: { fontSize: 17, fontWeight: '600', color: colors.text },
  noteBox: { height: 110, paddingTop: 12, textAlignVertical: 'top' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  photo: { width: 110, height: 110, borderRadius: 12, backgroundColor: colors.blueSoft },
  remove: { position: 'absolute', top: 0, right: 0, width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(17,24,39,0.75)', alignItems: 'center', justifyContent: 'center' },
})
