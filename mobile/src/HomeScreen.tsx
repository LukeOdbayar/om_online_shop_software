// Home: big buttons, today's numbers, what needs doing, and the jobs that are coming.
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { api, type HomeJob, type HomeTodo, type Me } from './api'
import { Badge, Banner, Loading } from './components/Blocks'
import BigButton from './components/BigButton'
import LangSwitch from './components/LangSwitch'
import Money from './components/Money'
import { dayOf, formatLongDay, greeting, timeOf, today } from './format'
import { errorText, useI18n, type Lang, type T } from './i18n'
import type { TabProps } from './Tabs'
import { colors, ui } from './ui'
import { useLoad } from './useLoad'
import { jobStatus, jobTitle, todoText } from './words'

// A button is not there when the person may not do it.
type Props = TabProps & { me: Me; onSell?: () => void; onTakeIn?: () => void; onJob?: (id: string) => void; onLogout: () => void }

export default function HomeScreen({ active, me, onSell, onTakeIn, onJob, onLogout }: Props) {
  const { t, lang } = useI18n()
  const { data: home, setData, error, busy, reload } = useLoad(api.home, active)
  const [tickError, setTickError] = useState('')

  async function tick(todo: HomeTodo) {
    const show = (done: boolean) =>
      setData((h) => h && { ...h, todos: h.todos.map((x) => (x.key === todo.key ? { ...x, done } : x)) })
    setTickError('')
    show(!todo.done)
    try {
      await api.todoDone(todo.key, !todo.done)
    } catch (e) {
      show(todo.done)
      setTickError(errorText(t, e))
    }
  }

  const nextId = home?.next_job_id
  const next = home?.jobs?.find((j) => j.id === nextId)

  return (
    <ScrollView contentContainerStyle={ui.page} refreshControl={<RefreshControl refreshing={busy && home !== null} onRefresh={reload} />}>
      <View style={[ui.between, { alignItems: 'flex-start' }]}>
        <View style={ui.grow}>
          <Text style={ui.h1} accessibilityRole="header">
            {t(`home.${greeting()}`, { name: me.name })}
          </Text>
          <Text style={ui.note}>{formatLongDay(today(), lang)}</Text>
        </View>
        <LangSwitch />
      </View>

      {onSell && <BigButton title={t('home.newSale')} kind="green" onPress={onSell} style={{ minHeight: 72 }} />}
      {onTakeIn && <BigButton title={t('home.takeIn')} kind="outline" onPress={onTakeIn} />}

      {!home && <Loading error={error} onAgain={reload} />}
      {home && error !== null && <Banner tone="red">{errorText(t, error, 'err.load')}</Banner>}

      {home && nextId && onJob && (
        <View style={[ui.card, { borderColor: colors.blue, borderWidth: 2 }]}>
          <Text style={ui.note}>{t('home.nextJob')}</Text>
          {next && (
            <View>
              <Text style={ui.h2}>{jobTitle(next, t)}</Text>
              <Text style={ui.body}>
                {whenText(next.scheduled_at, t, lang)} · {next.customer}
              </Text>
            </View>
          )}
          <BigButton title={t('common.open')} label={`${t('common.open')}: ${t('home.nextJob')}`} onPress={() => onJob(nextId)} />
        </View>
      )}

      {home && (home.today.sales || home.today.owed) && (
        <View style={ui.row}>
          {home.today.sales && (
            <View style={[ui.card, styles.half]}>
              <Text style={ui.note}>{t('home.sales')}</Text>
              <Money value={home.today.sales.total} style={ui.big} />
              <Text style={ui.note}>{t('home.receipts', { n: home.today.sales.count })}</Text>
            </View>
          )}
          {home.today.owed && (
            <View style={[ui.card, styles.half]}>
              <Text style={ui.note}>{t('home.owed')}</Text>
              <Money value={home.today.owed.total} style={ui.big} />
              <Text style={ui.note}>{t('home.customers', { n: home.today.owed.count })}</Text>
            </View>
          )}
        </View>
      )}

      {home && (
        <View style={ui.card}>
          <Text style={ui.h2} accessibilityRole="header">
            {t('home.needs')}
          </Text>
          {tickError !== '' && <Banner tone="red">{tickError}</Banner>}
          {home.todos.length === 0 && <Text style={ui.body}>{t('home.nothing')}</Text>}
          {home.todos.map((todo) => {
            const { title, detail } = todoText(todo, home.can.only_my_jobs, t, lang)
            const jobId = todo.type === 'job_today' || todo.type === 'job_unpaid' ? todo.key.split(':')[1] : null
            const words = (
              <>
                <Text style={[ui.strong, todo.done && styles.doneText]}>{title}</Text>
                <Text style={ui.note}>{detail}</Text>
              </>
            )
            return (
              <View key={todo.key} style={[ui.row, ui.split]}>
                <Pressable
                  style={styles.tick}
                  onPress={() => tick(todo)}
                  accessibilityRole="checkbox"
                  accessibilityLabel={t('home.tick', { title })}
                  accessibilityState={{ checked: todo.done }}
                >
                  <View style={[ui.box, todo.done && ui.boxOn]}>{todo.done && <Text style={ui.tick}>✓</Text>}</View>
                </Pressable>
                {jobId && onJob ? (
                  <Pressable style={ui.grow} onPress={() => onJob(jobId)} accessibilityRole="button">
                    {words}
                  </Pressable>
                ) : (
                  <View style={ui.grow}>{words}</View>
                )}
              </View>
            )
          })}
          {home.more_todos > 0 && <Text style={ui.note}>{t('home.more', { n: home.more_todos })}</Text>}
        </View>
      )}

      {home?.jobs && (
        <View style={ui.card}>
          <Text style={ui.h2} accessibilityRole="header">
            {t('home.jobs')}
          </Text>
          {home.jobs.length === 0 && <Text style={ui.body}>{t('home.noJobs')}</Text>}
          {home.jobs.map((j) => (
            <Pressable key={j.id} style={[ui.split, { gap: 4 }]} disabled={!onJob} onPress={() => onJob?.(j.id)} accessibilityRole="button">
              <JobLine job={j} withPerson={!home.can.only_my_jobs} />
            </Pressable>
          ))}
        </View>
      )}

      <BigButton title={t('login.logout')} kind="outline" onPress={onLogout} />
    </ScrollView>
  )
}

// "Today, 14:30" or "Tuesday, 1 December, 14:30"
function whenText(iso: string, t: T, lang: Lang) {
  return `${dayOf(iso) === today() ? t('jobs.today') : formatLongDay(dayOf(iso), lang)}, ${timeOf(iso)}`
}

function JobLine({ job, withPerson }: { job: HomeJob; withPerson: boolean }) {
  const { t, lang } = useI18n()
  const status = jobStatus(job.status, job.paid)
  return (
    <>
      <View style={ui.between}>
        <Text style={[ui.strong, ui.grow]}>{whenText(job.scheduled_at, t, lang)}</Text>
        <Badge tone={status.tone} text={t(status.label)} />
      </View>
      <Text style={ui.body}>{jobTitle(job, t)}</Text>
      <Text style={ui.note}>
        {job.customer}
        {withPerson && ` · ${job.assignee}`}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  half: { flex: 1, alignSelf: 'stretch', gap: 4 },
  tick: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  doneText: { textDecorationLine: 'line-through', color: colors.muted },
})
