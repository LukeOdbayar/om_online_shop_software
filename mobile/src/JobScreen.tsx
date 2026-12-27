// One job, from "I'm here" to being paid. Everything is saved right away.
import { useState } from 'react'
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { api, ApiError, wasRefused, type Job, type JobPart, type PayMethod } from './api'
import { Badge, Banner, Header, Loading } from './components/Blocks'
import BigButton from './components/BigButton'
import MethodButtons from './components/MethodButtons'
import Money, { MoneyInput } from './components/Money'
import PartPicker from './components/PartPicker'
import PhotoButton from './components/PhotoButton'
import Sheet from './components/Sheet'
import { dayOf, formatLongDay, formatMoney, timeOf } from './format'
import { errorText, useI18n } from './i18n'
import { colors, ui } from './ui'
import { useLoad } from './useLoad'
import { jobStatus, jobTitle, seedName } from './words'

export default function JobScreen({ id, active, onBack }: { id: string; active: boolean; onBack: () => void }) {
  const { t, lang } = useI18n()
  const { data: job, setData: setJob, error: loadError, reload } = useLoad(() => api.job(id), active)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [price, setPrice] = useState<number | null | undefined>(undefined) // undefined = not touched
  const [adding, setAdding] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [method, setMethod] = useState<PayMethod>('cash')
  const [clientKey, setClientKey] = useState('') // goes with the payment on every try, so it is saved only once
  const [sent, setSent] = useState<'paid' | 'later' | null>(null) // the button that was pressed, until the server has answered

  // Saves a change and shows the job as it is after it. Gives the job, or null when it did not work.
  async function run(save: () => Promise<Job>): Promise<Job | null> {
    setError('')
    setBusy(true)
    try {
      const next = await save()
      setJob(next)
      return next
    } catch (e) {
      setError(errorText(t, e))
      if (e instanceof ApiError) reload() // the job or the stock changed: show how it really is
      return null
    } finally {
      setBusy(false)
    }
  }

  if (!job) {
    return (
      <View style={ui.page}>
        <Header title={t('jobs.title')} onBack={onBack} />
        <Loading error={loadError} onAgain={reload} />
      </View>
    )
  }

  const status = jobStatus(job.status, job.owes === 0)
  const open = job.status === 'booked' || job.status === 'working'
  const partsTotal = job.parts.reduce((s, p) => s + p.qty * p.price, 0)
  const workPrice = price === undefined ? job.work_price : (price ?? 0)
  const priceChanged = open && workPrice !== job.work_price
  const total = open ? workPrice + partsTotal : job.total
  const left = job.checks.filter((c) => !c.done).length
  const paying = finishing && job.status === 'working'
  const lost = sent !== null && !busy // the answer never came: only the same button can be pressed again

  // Shows the tick at once and takes it back when it could not be saved.
  async function tick(checkId: string, done: boolean) {
    const show = (d: boolean) => setJob((j) => j && { ...j, checks: j.checks.map((c) => (c.id === checkId ? { ...c, done: d } : c)) })
    setError('')
    show(done)
    try {
      await api.tickStep(id, checkId, done)
    } catch (e) {
      show(!done)
      setError(errorText(t, e))
      if (e instanceof ApiError) reload()
    }
  }

  // The API takes the whole list of parts each time.
  function setPart(productId: string, qty: number) {
    const others = job!.parts.filter((p) => p.product_id !== productId).map((p) => ({ product_id: p.product_id, qty: p.qty }))
    return run(() => api.saveParts(id, qty > 0 ? [...others, { product_id: productId, qty }] : others))
  }

  async function savePrice() {
    if (workPrice <= 0) {
      setError(t('job.priceErr'))
      return false
    }
    const saved = await run(() => api.saveWorkPrice(id, workPrice))
    if (saved) setPrice(undefined)
    return saved !== null
  }

  async function askPayment() {
    if (priceChanged && !(await savePrice())) return
    setError('')
    if (!sent) setClientKey(randomUUID())
    setFinishing(true)
  }

  async function finish(how: 'paid' | 'later') {
    setError('')
    setBusy(true)
    setSent(how)
    try {
      setJob(await api.finishJob(id, how === 'later' ? null : { method, paid: total }, clientKey))
      setSent(null)
      setFinishing(false)
    } catch (e) {
      if (wasRefused(e)) {
        setError(errorText(t, e))
        setSent(null)
        reload()
      }
    } finally {
      setBusy(false)
    }
  }

  function openLink(url: string, other?: string) {
    Linking.openURL(url)
      .catch(() => (other ? Linking.openURL(other) : Promise.reject()))
      .catch(() => setError(t('err.open')))
  }
  const place = encodeURIComponent(job.address)
  const map = () =>
    openLink(Platform.OS === 'ios' ? `http://maps.apple.com/?q=${place}` : `geo:0,0?q=${place}`, `https://www.google.com/maps/search/?api=1&query=${place}`)

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
        <Header title={jobTitle(job, t)} onBack={onBack} />

        <View style={ui.card}>
          <View style={ui.between}>
            <Text style={ui.strong}>{job.code}</Text>
            <Badge tone={status.tone} text={t(status.label)} />
          </View>
          <Text style={ui.h2}>
            {formatLongDay(dayOf(job.scheduled_at), lang)}, {timeOf(job.scheduled_at)}
          </Text>
          <Text style={ui.body}>
            {job.customer} · {job.phone}
          </Text>
          {job.address !== '' && (
            <View>
              <Text style={ui.note}>{t('job.address')}</Text>
              <Text style={ui.body}>{job.address}</Text>
            </View>
          )}
          {job.note !== '' && (
            <View>
              <Text style={ui.note}>{t('job.note')}</Text>
              <Text style={ui.body}>{job.note}</Text>
            </View>
          )}
          <View style={ui.row}>
            {job.phone !== '' && <BigButton title={t('job.call')} label={`${t('job.call')}: ${job.phone}`} kind="outline" style={ui.grow} onPress={() => openLink(`tel:${job.phone}`)} />}
            {job.address !== '' && <BigButton title={t('job.map')} kind="outline" style={ui.grow} onPress={map} />}
          </View>
        </View>

        {job.status === 'booked' && <BigButton title={t('job.start')} kind="green" busy={busy} style={{ minHeight: 72 }} onPress={() => run(() => api.startJob(id))} />}

        {job.checks.length > 0 && (
          <View style={ui.card}>
            <Text style={ui.h2}>{t('job.checks')}</Text>
            {job.status === 'booked' && <Text style={ui.note}>{t('job.checksStart')}</Text>}
            {job.checks.map((c) => (
              <Pressable
                key={c.id}
                style={[ui.row, styles.check, job.status !== 'working' && !c.done && ui.off]}
                disabled={job.status !== 'working'}
                onPress={() => tick(c.id, !c.done)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: c.done, disabled: job.status !== 'working' }}
              >
                <View style={[ui.box, styles.box, c.done && ui.boxOn]}>{c.done && <Text style={ui.tick}>✓</Text>}</View>
                <Text style={[ui.body, ui.grow]}>{seedName(c.text, t)}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {(open || job.parts.length > 0) && (
          <View style={ui.card}>
            <Text style={ui.h2}>{t('job.parts')}</Text>
            {job.parts.length === 0 && <Text style={ui.body}>{t('job.partsNone')}</Text>}
            {job.parts.map((p) => (
              <PartRow key={p.product_id} part={p} open={open} busy={busy} onQty={(qty) => setPart(p.product_id, qty)} />
            ))}
            {open && (
              <>
                <BigButton title={`+ ${t('job.partsAdd')}`} kind="outline" disabled={busy} onPress={() => setAdding(true)} />
                <Text style={ui.note}>{t('job.partsNote')}</Text>
              </>
            )}
          </View>
        )}

        {job.status !== 'cancelled' && (
          <View style={ui.card}>
            <Text style={ui.h2}>{t('job.photos')}</Text>
            {job.photos.length === 0 && <Text style={ui.body}>{t('job.photosNone')}</Text>}
            <View style={styles.photos}>
              {job.photos.map((p, i) => (
                <Image key={p.id} source={api.jobPhoto(id, p.id)} style={styles.photo} accessibilityLabel={t('cam.photo', { n: i + 1 })} />
              ))}
            </View>
            <PhotoButton onPhoto={async (uri) => setJob(await api.sendJobPhoto(id, uri))} />
          </View>
        )}

        <View style={ui.card}>
          <Text style={ui.h2}>{t('job.price')}</Text>
          {open ? (
            <View style={{ gap: 10 }}>
              <Text style={[ui.label, { marginBottom: 0 }]}>{t('job.workPrice')}</Text>
              <MoneyInput value={price === undefined ? job.work_price : price} onChange={setPrice} editable={!busy} accessibilityLabel={t('job.workPrice')} />
              {priceChanged && <BigButton title={t('job.savePrice')} kind="outline" busy={busy} onPress={savePrice} />}
            </View>
          ) : (
            <View style={ui.between}>
              <Text style={ui.body}>{t('job.work')}</Text>
              <Money value={job.work_price} />
            </View>
          )}
          <View style={ui.between}>
            <Text style={ui.body}>{t('job.partsTotal')}</Text>
            <Money value={partsTotal} />
          </View>
          <View style={[ui.between, ui.split]}>
            <Text style={ui.h2}>{t('common.total')}</Text>
            <Money value={total} style={ui.big} />
          </View>
          {job.owes > 0 && <Banner tone="yellow">{t('job.owes', { m: formatMoney(job.owes) })}</Banner>}
        </View>

        {job.status === 'working' && <BigButton title={t('job.finish')} kind="green" busy={busy} style={{ minHeight: 72 }} onPress={askPayment} />}

        <PartPicker
          visible={adding}
          inJob={(productId) => job.parts.find((p) => p.product_id === productId)?.qty ?? 0}
          onClose={() => setAdding(false)}
          onChoose={(productId, qty) => {
            setAdding(false)
            setPart(productId, qty)
          }}
        />

        <Sheet visible={paying} title={t('job.finish')} onClose={() => setFinishing(false)}>
          <ScrollView contentContainerStyle={ui.page}>
            {left > 0 && <Banner tone="yellow">{t('job.unticked', { n: left })}</Banner>}
            <View style={ui.card}>
              <View style={ui.between}>
                <Text style={ui.h2}>{t('common.total')}</Text>
                <Money value={total} style={ui.big} />
              </View>
              <Text style={ui.note}>{t('job.finishNote')}</Text>
            </View>
            <View style={ui.card}>
              <Text style={ui.h2}>{t('job.how', { name: job.customer })}</Text>
              <MethodButtons value={method} onChange={setMethod} disabled={busy || lost} />
              <BigButton title={t('job.paid', { m: formatMoney(total) })} kind="green" busy={busy && sent !== 'later'} disabled={sent === 'later'} style={{ minHeight: 68 }} onPress={() => finish('paid')} />
            </View>
            <View style={ui.card}>
              <BigButton title={t('job.later')} kind="outline" busy={busy && sent === 'later'} disabled={sent === 'paid'} onPress={() => finish('later')} />
              <Text style={ui.note}>{t('job.laterNote', { name: job.customer, m: formatMoney(total) })}</Text>
            </View>
            {error !== '' && <Banner tone="red">{error}</Banner>}
            {lost && <Banner tone="yellow">{t('job.lost')}</Banner>}
          </ScrollView>
        </Sheet>
      </ScrollView>
      {error !== '' && !paying && (
        <View style={styles.error}>
          <Banner tone="red">{error}</Banner>
        </View>
      )}
    </View>
  )
}

// open = the job is not finished, so the number can still change
function PartRow({ part: p, open, busy, onQty }: { part: JobPart; open: boolean; busy: boolean; onQty: (qty: number) => void }) {
  const { t } = useI18n()
  return (
    <View style={[ui.split, { gap: 8 }]}>
      <Text style={ui.strong}>{p.name}</Text>
      <View style={ui.between}>
        <Text style={[ui.note, ui.grow]}>{open ? t('job.each', { m: formatMoney(p.price), n: p.stock }) : t('job.eachOnly', { m: formatMoney(p.price) })}</Text>
        {open ? (
          <View style={ui.row}>
            <Square sign="−" label={t('pay.less', { name: p.name })} disabled={busy} onPress={() => onQty(p.qty - 1)} />
            <Text style={[ui.big, styles.qty]}>{p.qty}</Text>
            <Square sign="+" label={t('job.more', { name: p.name })} disabled={busy || p.qty >= p.stock} onPress={() => onQty(p.qty + 1)} />
          </View>
        ) : (
          <Text style={ui.strong}>× {p.qty}</Text>
        )}
      </View>
    </View>
  )
}

function Square({ sign, label, disabled, onPress }: { sign: string; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [ui.square, (disabled || pressed) && ui.off]} disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Text style={ui.squareText}>{sign}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  check: { minHeight: 56, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 },
  box: { width: 32, height: 32 },
  qty: { minWidth: 36, textAlign: 'center' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  error: { paddingHorizontal: 16, paddingVertical: 10 },
  photo: { width: 100, height: 100, borderRadius: 12, backgroundColor: colors.blueSoft },
})
