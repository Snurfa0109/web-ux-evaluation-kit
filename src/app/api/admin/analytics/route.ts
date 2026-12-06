import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/app/api/auth/[...nextauth]/route'
import { prisma } from '@/lib/prisma'
import { computeEffectivePhaseStatus } from '@/lib/phase-helper'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [
    totalParticipants,
    ueqCount,
    uatCount,
    susResponses,
    ueqResponses,
    uatFeedbacks,
    uatTaskResponses,
    phases,
  ] = await Promise.all([
    prisma.participant.count(),
    prisma.ueqResponse.count(),
    prisma.uatOverallFeedback.count(),
    prisma.susResponse.findMany({
      select: { susScore: true, completedAt: true, phaseId: true, phase: { select: { phaseNumber: true } } }
    }),
    prisma.ueqResponse.findMany({
      select: { attractiveness: true, perspicuity: true, efficiency: true, dependability: true, stimulation: true, novelty: true, completedAt: true }
    }),
    prisma.uatOverallFeedback.findMany({ select: { meanRating: true } }),
    prisma.uatTaskResponse.findMany({ select: { status: true, phaseId: true } }),
    prisma.studyPhase.findMany({ orderBy: { phaseNumber: 'asc' } }),
  ])

  const sus1Responses = susResponses.filter(r => r.phase?.phaseNumber === 1 || r.phaseId === 1)
  const sus4Responses = susResponses.filter(r => r.phase?.phaseNumber === 4 || r.phaseId === 30001)

  const calcSusStats = (rows: typeof susResponses) => {
    const count = rows.length
    const avg = count > 0 ? parseFloat((rows.reduce((a, b) => a + b.susScore, 0) / count).toFixed(2)) : null
    const buckets = [
      rows.filter(r => r.susScore < 51).length,
      rows.filter(r => r.susScore >= 51 && r.susScore <= 67.99).length,
      rows.filter(r => r.susScore >= 68 && r.susScore <= 80.29).length,
      rows.filter(r => r.susScore >= 80.3).length,
    ]
    return { count, avg, buckets }
  }

  const sus1Stats = calcSusStats(sus1Responses)
  const sus4Stats = calcSusStats(sus4Responses)

  // Participants who completed all 4 phases (SUS P1, UEQ P2, UAT P3, SUS P4)
  const participants = await prisma.participant.findMany({
    include: {
      susResponses: { select: { phaseId: true, phase: { select: { phaseNumber: true } } } },
      ueqResponses: { select: { id: true } },
      uatOverallFeedback: { select: { id: true } },
    }
  })
  const completedAll = participants.filter(p => {
    const hasS1 = p.susResponses.some(r => r.phase?.phaseNumber === 1 || r.phaseId === 1)
    const hasS4 = p.susResponses.some(r => r.phase?.phaseNumber === 4 || r.phaseId === 30001)
    return hasS1 && hasS4 && p.ueqResponses.length > 0 && p.uatOverallFeedback.length > 0
  }).length

  const avgUeq = ueqResponses.length > 0 ? {
    attractiveness: ueqResponses.reduce((a, b) => a + b.attractiveness, 0) / ueqResponses.length,
    perspicuity:    ueqResponses.reduce((a, b) => a + b.perspicuity, 0) / ueqResponses.length,
    efficiency:     ueqResponses.reduce((a, b) => a + b.efficiency, 0) / ueqResponses.length,
    dependability:  ueqResponses.reduce((a, b) => a + b.dependability, 0) / ueqResponses.length,
    stimulation:    ueqResponses.reduce((a, b) => a + b.stimulation, 0) / ueqResponses.length,
    novelty:        ueqResponses.reduce((a, b) => a + b.novelty, 0) / ueqResponses.length,
  } : null

  const avgUatAcceptance = uatFeedbacks.length > 0
    ? uatFeedbacks.reduce((a, b) => a + b.meanRating, 0) / uatFeedbacks.length
    : null

  const phase3 = phases.find(p => p.instrument === 'UAT')
  let uatSuccessRate: number | null = null
  if (phase3) {
    const p3Tasks = uatTaskResponses.filter(r => r.phaseId === phase3.id)
    if (p3Tasks.length > 0) {
      uatSuccessRate = (p3Tasks.filter(r => r.status === 'BERHASIL').length / p3Tasks.length) * 100
    }
  }

  const mappedPhases = phases.map(phase => {
    const schedule = computeEffectivePhaseStatus(phase)
    return {
      ...phase,
      effectiveStatus: schedule.effectiveStatus,
      isExpired: schedule.isExpired,
      isUpcoming: schedule.isUpcoming,
      scheduleMessage: schedule.scheduleMessage,
    }
  })

  return NextResponse.json({
    totalParticipants,
    susCount: sus1Stats.count,
    sus1Count: sus1Stats.count,
    sus4Count: sus4Stats.count,
    ueqCount,
    uatCount,
    completedAll,
    avgSus: sus1Stats.avg,
    avgSus1: sus1Stats.avg,
    avgSus4: sus4Stats.avg,
    avgUeq,
    avgUatAcceptance: avgUatAcceptance ? parseFloat(avgUatAcceptance.toFixed(2)) : null,
    uatSuccessRate: uatSuccessRate ? parseFloat(uatSuccessRate.toFixed(2)) : null,
    phases: mappedPhases,
    susDistribution: sus1Stats.buckets,
    sus1Distribution: sus1Stats.buckets,
    sus4Distribution: sus4Stats.buckets,
    ueqResponses,
  })
}

