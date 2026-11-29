import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * Recalcula el puntaje mensual de uno o más limpiadores a partir de sus evaluaciones de performance.
 * Se usa al corregir el limpiador de una evaluación: el anterior pierde esos puntos y el nuevo los recibe.
 * Misma fórmula que usa la app: 100 + otros ajustes + impacto del promedio de evaluaciones.
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const cleanerIds = Array.isArray(body.cleaner_ids) ? [...new Set(body.cleaner_ids.filter(Boolean))] : [];
    const monthPeriod = body.month_period;

    if (cleanerIds.length === 0 || !monthPeriod) {
      return Response.json({ error: 'cleaner_ids y month_period son requeridos' }, { status: 400 });
    }

    const toArray = (res) => (Array.isArray(res) ? res : (res?.items || []));
    const results = [];

    for (const cleanerId of cleanerIds) {
      const scores = toArray(await base44.asServiceRole.entities.MonthlyCleanerScore.filter({
        cleaner_id: cleanerId,
        month_period: monthPeriod,
      }));
      const monthlyScore = scores[0];

      if (!monthlyScore) {
        results.push({ cleaner_id: cleanerId, skipped: true, reason: 'sin puntaje creado para ese mes' });
        continue;
      }

      const adjustments = toArray(await base44.asServiceRole.entities.ScoreAdjustment.filter({
        cleaner_id: cleanerId,
        month_period: monthPeriod,
      }));
      const performanceAdjustments = adjustments.filter((a) => a.category === 'Evaluación de Performance');
      const otherImpact = adjustments
        .filter((a) => a.category !== 'Evaluación de Performance')
        .reduce((sum, a) => sum + (a.points_impact || 0), 0);

      for (const adj of performanceAdjustments) {
        await base44.asServiceRole.entities.ScoreAdjustment.delete(adj.id);
      }

      const reviews = toArray(await base44.asServiceRole.entities.PerformanceReview.filter({
        cleaner_id: cleanerId,
        month_period: monthPeriod,
      }));

      let avgImpact = 0;
      let avgScore = 0;

      if (reviews.length > 0) {
        avgScore = reviews.reduce((sum, r) => sum + (r.overall_score || 0), 0) / reviews.length;
        const deduction = 100 - avgScore;
        avgImpact = deduction > 0 ? -deduction : 0;

        if (avgImpact !== 0) {
          await base44.asServiceRole.entities.ScoreAdjustment.create({
            monthly_score_id: monthlyScore.id,
            cleaner_id: cleanerId,
            month_period: monthPeriod,
            adjustment_type: 'deduction',
            category: 'Evaluación de Performance',
            points_impact: avgImpact,
            notes: `Promedio de ${reviews.length} evaluación(es): ${Number.isInteger(avgScore) ? avgScore : avgScore.toFixed(2)}/100`,
            admin_id: user.id,
            admin_name: user.full_name,
            date_applied: new Date().toISOString(),
          });
        }
      }

      const newScore = Math.max(0, Math.min(100, 100 + otherImpact + avgImpact));
      await base44.asServiceRole.entities.MonthlyCleanerScore.update(monthlyScore.id, {
        current_score: newScore,
      });

      results.push({
        cleaner_id: cleanerId,
        cleaner_name: monthlyScore.cleaner_name,
        reviews: reviews.length,
        average_score: Math.round(avgScore * 100) / 100,
        current_score: newScore,
      });
    }

    return Response.json({ success: true, month_period: monthPeriod, results });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}