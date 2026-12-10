import React, { useMemo } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Calendar, TrendingDown } from 'lucide-react';
import { hoursFromSchedule } from '@/lib/rentabilidadData';
import { getPriceForSchedule, calculateGST, extractDateOnly } from '@/components/utils/priceCalculations';
import ClientServiceProjection from '@/components/rentabilidad/ClientServiceProjection';

const money = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v || 0).toFixed(2)}`;

/**
 * Rentabilidad servicio por servicio de un cliente.
 * El costo laboral de cada servicio es el real (entradas de trabajo vinculadas por schedule_id);
 * el gasto fijo y la super se reparten por horas de servicio para que la suma cuadre
 * exactamente con la fila del cliente.
 */
export default function ClientServiceBreakdown({ client, row, schedules, workEntries, includeSuper }) {
    const { services, totals, unassignedLabor, monthly, currentNetPrice } = useMemo(() => {
        const totalServiceHours = (schedules || []).reduce((s, sc) => s + hoursFromSchedule(sc), 0);

        const laborBySchedule = new Map();
        (workEntries || []).forEach(e => {
            if (!e.schedule_id) return;
            laborBySchedule.set(e.schedule_id, (laborBySchedule.get(e.schedule_id) || 0) + (e.total_amount || 0));
        });

        const services = (schedules || []).map(sc => {
            const priceData = getPriceForSchedule(sc, client);
            const { base: income } = calculateGST(priceData.rawAmount, priceData.gstType);
            const hours = hoursFromSchedule(sc);
            const share = totalServiceHours > 0 ? hours / totalServiceHours : 0;
            const labor = laborBySchedule.get(sc.id) || 0;
            const fixed = (row?.distributedFixedCost || 0) * share;
            const superCost = includeSuper ? (row?.distributedSuper || 0) * share : 0;
            const net = income - labor - fixed - superCost;
            const dateStr = extractDateOnly(sc.start_time);
            return {
                id: sc.id,
                dateStr,
                timeLabel: `${String(sc.start_time).substring(11, 16)} - ${String(sc.end_time).substring(11, 16)}`,
                cleaners: sc.cleaner_ids?.length || 0,
                paymentMethod: sc.billed_payment_method_snapshot || client?.payment_method || '',
                gstType: priceData.gstType,
                month: String(sc.start_time).substring(0, 7),
                income, hours, labor, fixed, superCost, net,
                pct: income > 0 ? (net / income) * 100 : null,
                noHours: !laborBySchedule.has(sc.id),
            };
        }).sort((a, b) => b.dateStr.localeCompare(a.dateStr));

        const sum = (k) => services.reduce((s, x) => s + x[k], 0);
        const totals = {
            income: sum('income'), hours: sum('hours'), labor: sum('labor'),
            fixed: sum('fixed'), superCost: sum('superCost'), net: sum('net'), count: services.length,
        };
        // Lo que el cliente pagó en mano de obra y no quedó atado a un servicio facturado
        const unassignedLabor = (row?.totalLaborCost || 0) - totals.labor;

        // Comportamiento mes a mes dentro del período seleccionado
        const byMonth = new Map();
        const ensure = (m) => {
            if (!byMonth.has(m)) byMonth.set(m, { month: m, income: 0, labor: 0, hours: 0, services: 0, fixed: 0, superCost: 0 });
            return byMonth.get(m);
        };
        services.forEach(s => {
            const m = ensure(s.month);
            m.income += s.income; m.hours += s.hours; m.services += 1;
        });
        (workEntries || []).forEach(w => {
            ensure(String(w.work_date).substring(0, 7)).labor += (w.total_amount || 0);
        });
        byMonth.forEach(m => {
            const share = totalServiceHours > 0 ? m.hours / totalServiceHours : 0;
            m.fixed = (row?.distributedFixedCost || 0) * share;
            m.superCost = includeSuper ? (row?.distributedSuper || 0) * share : 0;
            m.net = m.income - m.labor - m.fixed - m.superCost;
        });
        const monthly = [...byMonth.values()]
            .filter(m => m.income > 0 || m.labor > 0)
            .sort((a, b) => a.month.localeCompare(b.month));

        const currentNetPrice = calculateGST(
            client?.current_service_price || 0,
            client?.gst_type || 'inclusive'
        ).base;

        return { services, totals, unassignedLabor, monthly, currentNetPrice };
    }, [client, row, schedules, workEntries, includeSuper]);

    if (!schedules || schedules.length === 0) {
        return (
            <div>
                <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-blue-600" />
                    Rentabilidad por Servicio
                </h4>
                <div className="text-center py-4 text-slate-500 text-xs border border-slate-200 rounded-lg bg-white">
                    No hay servicios facturados en el período
                </div>
            </div>
        );
    }

    const lossCount = services.filter(s => s.net < 0).length;
    const footerNet = includeSuper ? row.realMarginWithSuper : row.realMargin;
    const footerPct = row.totalIncome > 0 ? (footerNet / row.totalIncome) * 100 : null;

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-blue-600" />
                    Rentabilidad por Servicio ({services.length})
                </h4>
                {lossCount > 0 ? (
                    <Badge className="bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-100">
                        <TrendingDown className="w-3 h-3 mr-1" />
                        {lossCount} de {services.length} en pérdida
                    </Badge>
                ) : (
                    <Badge className="bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">
                        Todos en positivo
                    </Badge>
                )}
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <Table>
                    <TableHeader className="bg-slate-100">
                        <TableRow>
                            <TableHead className="text-xs">Fecha</TableHead>
                            <TableHead className="text-right text-xs">Horas</TableHead>
                            <TableHead className="text-right text-xs">Venta</TableHead>
                            <TableHead className="text-right text-xs">Precio actual</TableHead>
                            <TableHead className="text-right text-xs">Costo laboral</TableHead>
                            <TableHead className="text-right text-xs">Gasto fijo</TableHead>
                            {includeSuper && <TableHead className="text-right text-xs">Super</TableHead>}
                            <TableHead className="text-right text-xs">Margen neto</TableHead>
                            <TableHead className="text-right text-xs">%</TableHead>
                            <TableHead className="text-center text-xs">Pago</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {services.map(s => {
                            const [y, m, d] = s.dateStr.split('-');
                            const oldPrice = currentNetPrice > 0 && s.income < currentNetPrice - 0.5;
                            return (
                                <TableRow key={s.id} className="text-xs hover:bg-slate-50">
                                    <TableCell>
                                        <div className="flex flex-col">
                                            <span>{format(new Date(parseInt(y), parseInt(m) - 1, parseInt(d)), 'd MMM yyyy', { locale: es })}</span>
                                            <span className="text-[10px] text-slate-500">{s.timeLabel} · {s.cleaners} limpiador(es)</span>
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {s.hours.toFixed(2)}h
                                        {s.noHours && (
                                            <span className="block text-[10px] text-amber-600">sin horas</span>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right font-bold text-emerald-700">{money(s.income)}</TableCell>
                                    <TableCell className={`text-right ${oldPrice ? 'text-amber-600 font-semibold' : 'text-slate-400'}`}>
                                        {money(currentNetPrice)}
                                    </TableCell>
                                    <TableCell className="text-right text-rose-700">{money(s.labor)}</TableCell>
                                    <TableCell className="text-right text-slate-600">({money(s.fixed)})</TableCell>
                                    {includeSuper && <TableCell className="text-right text-orange-600">({money(s.superCost)})</TableCell>}
                                    <TableCell className={`text-right font-bold ${s.net > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                        {money(s.net)}
                                    </TableCell>
                                    <TableCell className={`text-right font-semibold ${s.net > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                        {s.pct === null ? <span className="text-slate-400">—</span> : `${s.pct.toFixed(1)}%`}
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <Badge variant="outline" className="text-[10px] px-1 py-0">
                                            {s.paymentMethod === 'cash' ? '💵' : '📄'} {s.gstType === 'inclusive' ? 'Inc' : s.gstType === 'exclusive' ? 'Exc' : 'N/A'}
                                        </Badge>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                    <TableFooter className="bg-slate-100">
                        {Math.abs(unassignedLabor) > 0.01 && (
                            <TableRow className="text-xs">
                                <TableCell className="font-semibold text-slate-700" colSpan={4}>
                                    Costos sin servicio asignado (no vinculados a un servicio facturado)
                                </TableCell>
                                <TableCell className="text-right text-rose-700 font-semibold">{money(unassignedLabor)}</TableCell>
                                <TableCell colSpan={includeSuper ? 5 : 4} />
                            </TableRow>
                        )}
                        <TableRow className="text-xs font-bold">
                            <TableCell className="text-slate-900" colSpan={2}>TOTAL DEL CLIENTE</TableCell>
                            <TableCell className="text-right text-emerald-800">{money(totals.income)}</TableCell>
                            <TableCell className="text-right text-slate-400">—</TableCell>
                            <TableCell className="text-right text-rose-800">{money(row.totalLaborCost)}</TableCell>
                            <TableCell className="text-right text-slate-700">({money(row.distributedFixedCost)})</TableCell>
                            {includeSuper && <TableCell className="text-right text-orange-700">({money(row.distributedSuper)})</TableCell>}
                            <TableCell className={`text-right ${footerNet > 0 ? 'text-emerald-800' : 'text-rose-800'}`}>{money(footerNet)}</TableCell>
                            <TableCell className={`text-right ${footerNet > 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                                {footerPct === null ? '—' : `${footerPct.toFixed(1)}%`}
                            </TableCell>
                            <TableCell />
                        </TableRow>
                    </TableFooter>
                </Table>
            </div>

            <ClientServiceProjection
                monthly={monthly}
                row={row}
                includeSuper={includeSuper}
            />
        </div>
    );
}