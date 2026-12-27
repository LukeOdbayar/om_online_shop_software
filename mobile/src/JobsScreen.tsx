// My jobs: the ones left from earlier days, today, tomorrow and later. Tap one to open it.
import { useEffect } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { api, type JobRow } from './api'
import { Badge, Banner, Header, Loading } from './components/Blocks'
import { dayOf, formatLongDay, timeOf, today, tomorrow } from './format'
import { errorText, useI18n, type Key } from './i18n'
import JobScreen from './JobScreen'
import type { TabProps } from './Tabs'
import { ui } from './ui'
import { useLoad } from './useLoad'
import { jobStatus, jobTitle } from './words'

export default function JobsScreen({ active, setBack, jobId, onJob }: TabProps & { jobId: string | null; onJob: (id: string | null) => void }) {
  const { t } = useI18n()
  const { data: jobs, error, busy, reload } = useLoad(api.myJobs, active && jobId === null)

  useEffect(() => {
    setBack(jobId ? () => onJob(null) : null)
  })

  if (jobId) return <JobScreen key={jobId} id={jobId} active={active} onBack={() => onJob(null)} />

  const [now, next] = [today(), tomorrow()]
  const groups: { label: Key; is: (day: string) => boolean }[] = [
    { label: 'jobs.earlier', is: (d) => d < now },
    { label: 'jobs.today', is: (d) => d === now },
    { label: 'jobs.tomorrow', is: (d) => d === next },
    { label: 'jobs.later', is: (d) => d > next },
  ]

  return (
    <ScrollView contentContainerStyle={ui.page} refreshControl={<RefreshControl refreshing={busy && jobs !== null} onRefresh={reload} />}>
      <Header title={t('jobs.title')} />
      {!jobs && <Loading error={error} onAgain={reload} />}
      {jobs && error !== null && <Banner tone="red">{errorText(t, error, 'err.load')}</Banner>}
      {jobs?.length === 0 && <Text style={ui.body}>{t('jobs.none')}</Text>}
      {groups.map(({ label, is }) => {
        const list = (jobs ?? []).filter((j) => is(dayOf(j.scheduled_at)))
        if (list.length === 0) return null
        const withDay = label === 'jobs.earlier' || label === 'jobs.later'
        return (
          <View key={label} style={{ gap: 10 }}>
            <Text style={ui.h2} accessibilityRole="header">
              {t(label)}
            </Text>
            {list.map((j) => (
              <JobCard key={j.id} job={j} withDay={withDay} onOpen={() => onJob(j.id)} />
            ))}
          </View>
        )
      })}
    </ScrollView>
  )
}

function JobCard({ job: j, withDay, onOpen }: { job: JobRow; withDay: boolean; onOpen: () => void }) {
  const { t, lang } = useI18n()
  const status = jobStatus(j.status, j.owes === 0)
  return (
    <Pressable style={({ pressed }) => [ui.card, { gap: 4 }, pressed && ui.dim]} onPress={onOpen} accessibilityRole="button">
      <View style={ui.between}>
        <Text style={[ui.big, ui.grow]}>{timeOf(j.scheduled_at)}</Text>
        <Badge tone={status.tone} text={t(status.label)} />
      </View>
      {withDay && <Text style={ui.strong}>{formatLongDay(dayOf(j.scheduled_at), lang)}</Text>}
      <Text style={ui.strong}>{jobTitle(j, t)}</Text>
      <Text style={ui.body}>{j.customer}</Text>
      {j.address !== '' && <Text style={ui.note}>{j.address}</Text>}
    </Pressable>
  )
}
