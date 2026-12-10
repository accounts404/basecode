import React, { useState, useEffect, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { format, startOfMonth, endOfMonth, endOfDay, startOfDay, subMonths, addMonths, addDays } from "date-fns";
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { EXCLUDED_MONTHS, isExcludedMonth, fetchAllPages, hoursFromSchedule, classifyWorkEntry } from '@/lib/rentabilidadData';
import { es } from "date-fns/locale";
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from '@/components/ui/badge';
import { TrendingUp, TrendingDown, DollarSign, Users, Briefcase, Calendar, PiggyBank, BarChart, Target, Save, CheckCircle, Clock, GraduationCap, Search, Send, X, History, Eye, EyeOff, ChevronDown, ChevronRight } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from '@/components/ui/textarea';
import { calculateTotalIncomeFromBreakdown, mergeRevenueBreakdowns } from '@/components/utils/priceCalculations';
import { getPriceForSchedule, calculateGST, isDateInRange, extractDateOnly } from '@/components/utils/priceCalculations';

// FIX #4: usar base44 SDK en lugar de imports legacy
const FixedCost = base44.entities.FixedCost;
const Client = base44.entities.Client;
const WorkEntry = base44.entities.WorkEntry;
const Schedule = base44.entities.Schedule;

// Resumen vacío con todas las claves (un período sin datos no debe romper la vista)
const EMPTY_SUMMARY = {
    totalIncome: 0, totalLaborCost: 0, totalMargin: 0, totalHours: 0,
    totalRealMargin: 0, totalRealMarginWithSuper: 0,
    cashIncome: 0, nonCashIncome: 0, cashLaborCost: 0, invoiceLaborCost: 0,
    cashMargin: 0, invoiceMargin: 0, cashFixedCosts: 0, invoiceFixedCosts: 0,
    cashNetMargin: 0, invoiceNetMargin: 0, cashProfitability: 0, invoiceProfitability: 0,
    totalRealProfitPercentage: 0, totalRealProfitPercentageWithSuper: 0,
    totalRealMarginPerMonth: 0, totalRealMarginPerMonthWithSuper: 0,
    totalRealMarginPerService: 0, totalRealMarginPerServiceWithSuper: 0,
    hiddenInactiveCount: 0, hiddenInactiveIncome: 0, hiddenInactiveLabor: 0, hiddenInactiveRealMargin: 0,
};

// Solo se analizan meses cerrados: el mes en curso todavía no está completo
const lastCompletedMonthEnd = () => endOfMonth(subMonths(new Date(), 1));

const generateMonthOptions = () => {
    const months = [];
    const minDate = new Date(2025, 3, 1); // Abril 2025
    // Arranca en el mes anterior: el mes en curso no se analiza hasta que termina
    let date = startOfMonth(subMonths(new Date(), 1));

    while (date >= minDate) {
        const monthValue = format(date, 'yyyy-MM');
        if (monthValue !== '2025-08' && monthValue !== '2025-09') {
            months.push({
                value: monthValue,
                label: format(date, 'MMMM yyyy', { locale: es })
            });
        }
        date = subMonths(date, 1);
    }
    return months;
};



export default function RentabilityAnalysisTab({ 
    clients, 
    allFixedCosts, 
    trainingClientId,
    operationalCostClients,
    sortColumn,
    sortDirection,
    handleSort
}) {
    const [filterMode, setFilterMode] = useState('month'); // 'month' o 'range'
    const [selectedMonth, setSelectedMonth] = useState(format(subMonths(new Date(), 1), 'yyyy-MM'));
    const [rangeStartDate, setRangeStartDate] = useState(new Date('2025-04-01T00:00:00Z'));
    const [rangeEndDate, setRangeEndDate] = useState(lastCompletedMonthEnd());
    const [selectedPeriod, setSelectedPeriod] = useState(null);
    const [fixedCostInput, setFixedCostInput] = useState(0);
    const [savedFixedCosts, setSavedFixedCosts] = useState(0);
    const [savingFixedCosts, setSavingFixedCosts] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);
    const [monthOptions] = useState(generateMonthOptions());
    const [monthlyProcessedClientAnalysis, setMonthlyProcessedClientAnalysis] = useState([]);
    const [monthlyTrainingCost, setMonthlyTrainingCost] = useState({ hours: 0, amount: 0 });
    const [periodSchedules, setPeriodSchedules] = useState([]);
    const [error, setError] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [hideSentClients, setHideSentClients] = useState(false);
    const [sendModalOpen, setSendModalOpen] = useState(false);
    const [selectedClientForSend, setSelectedClientForSend] = useState(null);
    const [sendDate, setSendDate] = useState(new Date());
    const [sendNotes, setSendNotes] = useState('');
    const [historyModalOpen, setHistoryModalOpen] = useState(false);
    const [selectedClientForHistory, setSelectedClientForHistory] = useState(null);
    const [expandedClients, setExpandedClients] = useState(new Set());
    const [includeSuper, setIncludeSuper] = useState(() => {
        try { return localStorage.getItem('rentabilidad_includeSuper') === 'true'; } catch { return false; }
    });

    // Datos del período, filtrados en el servidor (no se carga todo el historial)
    const periodBounds = useMemo(() => {
        if (filterMode === 'month' && selectedMonth) {
            const [year, month] = selectedMonth.split('-').map(Number);
            const start = startOfMonth(new Date(year, month - 1, 1));
            return { start, end: endOfMonth(start) };
        }
        return { start: startOfDay(rangeStartDate), end: endOfDay(rangeEndDate) };
    }, [filterMode, selectedMonth, rangeStartDate, rangeEndDate]);

    const periodKey = `${format(periodBounds.start, 'yyyy-MM-dd')}_${format(periodBounds.end, 'yyyy-MM-dd')}`;

    const { data: periodData, isLoading: isLoadingPeriod } = useQuery({
        queryKey: ['rentabilidad-periodo', periodKey],
        queryFn: async () => {
            const fromDate = format(periodBounds.start, 'yyyy-MM-dd');
            const toExclusive = format(addDays(periodBounds.end, 1), 'yyyy-MM-dd');
            const [entries, schedules] = await Promise.all([
                fetchAllPages(WorkEntry, { work_date: { $gte: fromDate, $lt: toExclusive } }),
                fetchAllPages(Schedule, { start_time: { $gte: `${fromDate}T00:00:00`, $lt: `${toExclusive}T00:00:00` } }),
            ]);
            return {
                workEntries: entries.filter(e => !isExcludedMonth(e.work_date)),
                schedules: schedules.filter(s => !isExcludedMonth(s.start_time)),
            };
        },
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
        placeholderData: keepPreviousData,
    });

    const allWorkEntries = periodData?.workEntries || [];
    const allSchedules = periodData?.schedules || [];

    useEffect(() => {
        if (clients.length > 0) {
            if (filterMode === 'month' && selectedMonth) {
                loadMonthData(selectedMonth);
            } else if (filterMode === 'range' && rangeStartDate && rangeEndDate) {
                loadRangeData(rangeStartDate, rangeEndDate);
            }
        }
    }, [filterMode, selectedMonth, rangeStartDate, rangeEndDate, clients, allWorkEntries, allSchedules, allFixedCosts]);

    // Un solo valor por período: el registro guardado más recientemente (evita duplicados)
    const getFixedCostAmount = (period) => {
        const records = allFixedCosts.filter(fc => fc.period === period);
        if (records.length === 0) return 0;
        const newest = records.reduce((latest, record) =>
            (record.created_date || '') > (latest.created_date || '') ? record : latest, records[0]);
        return Number(newest.amount) || 0;
    };

    const loadRangeData = async (startDate, endDate) => {
        setError('');
        try {
            const periodStart = startDate;
            const periodEnd = endOfDay(endDate);
            setSelectedPeriod({ start: periodStart, end: periodEnd });

            // Calcular gastos fijos para el rango
            const startPeriod = format(startDate, 'yyyy-MM');
            const endPeriod = format(endDate, 'yyyy-MM');
            const periodMonths = [];
            // CRITICO: Usar constructor local para evitar desfase UTC
            const [startYear, startMonth] = startPeriod.split('-').map(Number);
            let currentDate = new Date(startYear, startMonth - 1, 1);
            while (format(currentDate, 'yyyy-MM') <= endPeriod) {
                periodMonths.push(format(currentDate, 'yyyy-MM'));
                currentDate = addMonths(currentDate, 1);
            }

            // CRITICO: Para cada mes tomar solo el PRIMER registro (igual que en modo mes)
            // para evitar sumar duplicados si hay multiples entradas por periodo
            // CRITICO: Excluir Aug/Sep 2025 de los gastos fijos también
            const filteredPeriodMonths = periodMonths.filter(m => !EXCLUDED_MONTHS.includes(m));
            const totalRangeFixedCosts = filteredPeriodMonths.reduce((sum, period) => sum + getFixedCostAmount(period), 0);
            setFixedCostInput(totalRangeFixedCosts);
            setSavedFixedCosts(totalRangeFixedCosts);

            // Calcular meses en rango aquí para pasarlo directamente (evitar desincronización con useMemo)
            const totalDays = (endOfDay(endDate) - startDate) / (1000 * 60 * 60 * 24);
            const rawMonths = totalDays / 30.44;
            const EXCLUDED = ['2025-08', '2025-09'];
            const startStr = format(startDate, 'yyyy-MM');
            const endStr = format(endDate, 'yyyy-MM');
            let excludedCount = 0;
            EXCLUDED.forEach(m => { if (m >= startStr && m <= endStr) excludedCount++; });
            const computedMonthsInRange = Math.max(rawMonths - excludedCount, 1);

            // CRITICO: Pasar el valor calculado directamente para evitar condicion de carrera
            processData(periodStart, periodEnd, totalRangeFixedCosts, computedMonthsInRange);
        } catch (err) {
            console.error("Error loading range data:", err);
            setError("Error al cargar los datos del rango.");
        }
    };

    const loadMonthData = async (monthValue) => {
        setError('');
        try {
            const [year, month] = monthValue.split('-');
            const monthStart = startOfMonth(new Date(parseInt(year), parseInt(month) - 1));
            const monthEnd = endOfMonth(new Date(parseInt(year), parseInt(month) - 1));
            setSelectedPeriod({ start: monthStart, end: monthEnd });

            const currentFixedCostAmount = getFixedCostAmount(monthValue);
            setFixedCostInput(currentFixedCostAmount);
            setSavedFixedCosts(currentFixedCostAmount);

            // CRÍTICO: Pasar el valor calculado directamente para evitar condición de carrera (mes = 1 mes)
            processData(monthStart, monthEnd, currentFixedCostAmount, 1);
        } catch (err) {
            console.error("Error loading month data:", err);
            setError("Error al cargar los datos del mes.");
        }
    };

    const processData = (periodStart, periodEnd, fixedCostsValue = null, monthsCount = 1) => {
        try {
            // Usar el valor pasado si existe, sino usar el del estado
            const currentFixedCosts = fixedCostsValue !== null ? fixedCostsValue : (filterMode === 'month' ? savedFixedCosts : fixedCostInput);

            const clientMap = new Map(clients.map(c => [c.id, c]));
            const clientData = {};

            const filteredPeriodSchedules = allSchedules.filter(s => 
                isDateInRange(s.start_time, periodStart, periodEnd) &&
                s.xero_invoiced
            );
            
            setPeriodSchedules(filteredPeriodSchedules);

            filteredPeriodSchedules.forEach(schedule => {
                if (schedule.client_id === trainingClientId) return;

                const client = clientMap.get(schedule.client_id);
                if (!client) return;

                const clientId = client.id;
                if (!clientData[clientId]) {
                    clientData[clientId] = {
                        clientId: clientId,
                        clientName: client.name,
                        totalIncome: 0,
                        totalLaborCost: 0,
                        totalHours: 0,
                        serviceCount: 0,
                        revenueBreakdown: {},
                        currentServicePrice: client.current_service_price || 0,
                        gstType: client.gst_type || 'inclusive',
                    };
                }

                const priceData = getPriceForSchedule(schedule, client);
                const { base: netIncome } = calculateGST(priceData.rawAmount, priceData.gstType);
                
                const gstFactor = priceData.rawAmount > 0 ? (netIncome / priceData.rawAmount) : 1;
                
                let netBreakdownForSchedule = {};
                for (const type in priceData.breakdown) {
                    netBreakdownForSchedule[type] = priceData.breakdown[type] * gstFactor;
                }

                clientData[clientId].revenueBreakdown = mergeRevenueBreakdowns(clientData[clientId].revenueBreakdown, netBreakdownForSchedule);
                clientData[clientId].totalIncome += calculateTotalIncomeFromBreakdown(netBreakdownForSchedule);
                clientData[clientId].serviceCount += 1;
            });

            // Entrenamiento: se clasifica por actividad, así cuenta tanto el sistema antiguo
            // (cliente TRAINING) como los bloques nuevos de entrenamiento.
            let trainingHours = 0;
            let trainingAmount = 0;
            allWorkEntries.forEach(entry => {
                if (!isDateInRange(entry.work_date, periodStart, periodEnd)) return;
                if (classifyWorkEntry(entry, clientMap.get(entry.client_id)) !== 'entrenamiento') return;
                trainingHours += entry.hours || 0;
                trainingAmount += entry.total_amount || 0;
            });
            setMonthlyTrainingCost({ hours: trainingHours, amount: trainingAmount });

            // Solo entradas de cliente u operativas: supervisión y entrenamiento van a gasto fijo
            const periodWorkEntries = allWorkEntries.filter(e => {
                if (!isDateInRange(e.work_date, periodStart, periodEnd)) return false;
                const kind = classifyWorkEntry(e, clientMap.get(e.client_id));
                return kind === 'cliente' || kind === 'operativo';
            });

            periodWorkEntries.forEach(entry => {
                const clientId = entry.client_id;
                
                if (clientId === trainingClientId) return;

                if (!clientData[clientId]) {
                    const client = clientMap.get(clientId);
                    if (client) {
                        clientData[clientId] = {
                            clientId: clientId,
                            clientName: client.name,
                            totalIncome: 0,
                            revenueBreakdown: {},
                            totalLaborCost: 0,
                            totalHours: 0,
                            serviceCount: 0,
                            currentServicePrice: client.current_service_price || 0,
                            gstType: client.gst_type || 'inclusive',
                        };
                    }
                }
                
                if (clientData[clientId]) {
                    clientData[clientId].totalLaborCost += entry.total_amount || 0;
                    clientData[clientId].totalHours += entry.hours || 0;
                }
            });

            const opClientCost = Object.values(clientData)
                .filter(c => {
                    const client = clientMap.get(c.clientId);
                    return client?.client_type === 'operational_cost';
                })
                .reduce((sum, c) => sum + c.totalLaborCost, 0);
            // Supervisión: costo operativo no atado a ningún cliente (pago del supervisor)
            const supervisionCost = allWorkEntries
                .filter(e => isDateInRange(e.work_date, periodStart, periodEnd) &&
                    classifyWorkEntry(e, clientMap.get(e.client_id)) === 'supervision')
                .reduce((sum, e) => sum + (e.total_amount || 0), 0);
            const periodOperationalCost = opClientCost + supervisionCost;

            // CRÍTICO: Usar el valor correcto de gastos fijos
            const totalFixedCostsWithTraining = currentFixedCosts + trainingAmount + periodOperationalCost;

            // El denominador del reparto es exactamente la suma de horas de los clientes que
            // se muestran: así la suma de gastos fijos distribuidos = gasto fijo total del período.
            const totalPeriodHours = Object.values(clientData)
                .filter(c => clientMap.get(c.clientId)?.client_type !== 'operational_cost')
                .reduce((sum, c) => sum + (c.totalHours || 0), 0);

            // Super: base = todo el costo laboral del período (incluye supervisión y entrenamiento),
            // excluyendo solo la gasolina porque es un reembolso, no un pago por trabajo.
            // El total se reparte completo entre las horas de los clientes, igual que los gastos fijos.
            const allPeriodEntries = allWorkEntries.filter(e => isDateInRange(e.work_date, periodStart, periodEnd));
            const allPeriodBase = allPeriodEntries
                .filter(e => e.activity !== 'gasolina')
                .reduce((s, e) => s + (e.total_amount || 0), 0);
            const totalPeriodSuper = allPeriodBase * 0.12;
            const superPerHour = totalPeriodHours > 0 ? totalPeriodSuper / totalPeriodHours : 0;

            const profitData = Object.values(clientData).map(data => {
                const client = clientMap.get(data.clientId);
                const isCash = false;
                
                const incomePerHour = data.totalHours > 0 ? data.totalIncome / data.totalHours : 0;
                const laborCostPerHour = data.totalHours > 0 ? data.totalLaborCost / data.totalHours : 0;
                const margin = data.totalIncome - data.totalLaborCost;
                const marginPerHour = data.totalHours > 0 ? margin / data.totalHours : 0;

                const clientHourShare = totalPeriodHours > 0 ? data.totalHours / totalPeriodHours : 0;
                const distributedFixedCost = totalFixedCostsWithTraining * clientHourShare;
                const distributedSuper = superPerHour * data.totalHours;
                
                const fixedCostPerHour = data.totalHours > 0 ? distributedFixedCost / data.totalHours : 0;
                const realMargin = margin - distributedFixedCost;
                const realMarginWithSuper = realMargin - distributedSuper;
                const realMarginPerHour = data.totalHours > 0 ? realMargin / data.totalHours : 0;
                // Sin ingresos no existe porcentaje: se marca null (se muestra "Sin ingresos")
                const realProfitPercentage = data.totalIncome > 0 ? (realMargin / data.totalIncome) * 100 : null;
                const realProfitPercentageWithSuper = data.totalIncome > 0 ? (realMarginWithSuper / data.totalIncome) * 100 : null;
                const totalCostPerHour = laborCostPerHour + fixedCostPerHour;
                const realMarginPerMonth = monthsCount > 1 ? realMargin / monthsCount : realMargin;
                const realMarginPerMonthWithSuper = monthsCount > 1 ? realMarginWithSuper / monthsCount : realMarginWithSuper;
                const realMarginPerService = data.serviceCount > 0 ? realMargin / data.serviceCount : 0;
                const realMarginPerServiceWithSuper = data.serviceCount > 0 ? realMarginWithSuper / data.serviceCount : 0;

                return {
                    ...data,
                    isCash,
                    margin,
                    profitPercentage: data.totalIncome > 0 ? (margin / data.totalIncome) * 100 : 0,
                    distributedFixedCost,
                    distributedSuper,
                    realMargin,
                    realMarginWithSuper,
                    realMarginPerMonth,
                    realMarginPerMonthWithSuper,
                    realMarginPerService,
                    realMarginPerServiceWithSuper,
                    realProfitPercentage,
                    realProfitPercentageWithSuper,
                    incomePerHour,
                    laborCostPerHour,
                    marginPerHour,
                    fixedCostPerHour,
                    superCostPerHour: superPerHour,
                    realMarginPerHour,
                    totalCostPerHour,
                    totalCostPerHourWithSuper: totalCostPerHour + superPerHour,
                };
            }).filter(data => {
                const client = clientMap.get(data.clientId);
                return client?.client_type !== 'operational_cost' && (data.totalHours > 0 || data.totalIncome > 0);
            });

            setMonthlyProcessedClientAnalysis(profitData);

        } catch (err) {
            console.error("Error processing data:", err);
            setError("Error al procesar los datos.");
        }
    };

    const monthlyOperationalCosts = useMemo(() => {
        if (!selectedPeriod) return 0;

        // Clientes operativos + supervisión (el entrenamiento va en su propia tarjeta)
        const byId = new Map(clients.map(c => [c.id, c]));
        return allWorkEntries.reduce((sum, entry) => {
            if (!isDateInRange(entry.work_date, selectedPeriod.start, selectedPeriod.end)) return sum;
            const kind = classifyWorkEntry(entry, byId.get(entry.client_id));
            if (kind !== 'operativo' && kind !== 'supervision') return sum;
            return sum + (entry.total_amount || 0);
        }, 0);
    }, [allWorkEntries, clients, selectedPeriod]);

    const monthlyOperationalCostsDetails = useMemo(() => {
        if (!selectedPeriod) return [];

        const byId = new Map(clients.map(c => [c.id, c]));
        const costsByClient = {};
        allWorkEntries.forEach(entry => {
            if (!isDateInRange(entry.work_date, selectedPeriod.start, selectedPeriod.end)) return;
            const kind = classifyWorkEntry(entry, byId.get(entry.client_id));
            if (kind !== 'operativo' && kind !== 'supervision') return;

            // La supervisión se agrupa como un único costo operativo no atado a cliente
            const key = kind === 'supervision' ? '__supervision__' : entry.client_id;
            if (!costsByClient[key]) {
                costsByClient[key] = {
                    clientId: key,
                    clientName: kind === 'supervision' ? 'Supervisión (costo operativo)' : entry.client_name,
                    totalHours: 0,
                    totalLaborCost: 0
                };
            }
            costsByClient[key].totalHours += entry.hours || 0;
            costsByClient[key].totalLaborCost += entry.total_amount || 0;
        });

        return Object.values(costsByClient);
    }, [allWorkEntries, clients, selectedPeriod]);

    // FIX #9: calcular meses exactos basado en días reales, no diferencia de mes/año
    const monthsInRange = useMemo(() => {
        if (!selectedPeriod || filterMode !== 'range') return 1;
        
        const start = new Date(selectedPeriod.start);
        const end = new Date(selectedPeriod.end);
        const totalDays = (end - start) / (1000 * 60 * 60 * 24);
        const months = totalDays / 30.44; // promedio de días por mes
        
        // Descontar meses excluidos que caigan dentro del rango
        const EXCLUDED = ['2025-08', '2025-09'];
        const startStr = format(start, 'yyyy-MM');
        const endStr = format(end, 'yyyy-MM');
        let excludedMonths = 0;
        EXCLUDED.forEach(m => {
            if (m >= startStr && m <= endStr) excludedMonths++;
        });
        
        return Math.max(months - excludedMonths, 1);
    }, [selectedPeriod, filterMode]);

    const profitabilityData = useMemo(() => {
        if (!selectedPeriod || monthlyProcessedClientAnalysis.length === 0) {
            return { clientAnalysis: [], summary: { ...EMPTY_SUMMARY } };
        }

        const clientMap = new Map(clients.map(c => [c.id, c]));
        let filteredClientAnalysis = monthlyProcessedClientAnalysis;

        // FILTRAR clientes inactivos de la tabla (pero se mantienen en cálculos del summary)
        filteredClientAnalysis = filteredClientAnalysis.filter(clientAnalysis => {
            const client = clientMap.get(clientAnalysis.clientId);
            return client && client.active !== false; // Solo mostrar clientes activos en la tabla
        });

        // Aplicar filtro de búsqueda
        if (searchTerm.trim()) {
            filteredClientAnalysis = filteredClientAnalysis.filter(client => 
                client.clientName.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }

        // Usar effectiveSortColumn para ordenar por el campo con/sin super correcto
        const superMap = {
            'realMargin': 'realMarginWithSuper',
            'realMarginPerMonth': 'realMarginPerMonthWithSuper',
            'realMarginPerService': 'realMarginPerServiceWithSuper',
            'realProfitPercentage': 'realProfitPercentageWithSuper',
            'totalCostPerHour': 'totalCostPerHourWithSuper',
        };
        const activeSortColumn = includeSuper ? (superMap[sortColumn] || sortColumn) : sortColumn;

        const sortedClientAnalysis = [...filteredClientAnalysis].sort((a, b) => {
            let aValue = a[activeSortColumn];
            let bValue = b[activeSortColumn];

            if (sortColumn === 'clientName') {
                aValue = aValue?.toLowerCase() || '';
                bValue = bValue?.toLowerCase() || '';
                return sortDirection === 'asc' ? 
                    aValue.localeCompare(bValue) : 
                    bValue.localeCompare(aValue);
            }

            aValue = parseFloat(aValue) || 0;
            bValue = parseFloat(bValue) || 0;
            
            return sortDirection === 'asc' ? aValue - bValue : bValue - aValue;
        });
        
        // CRÍTICO: Recalcular cash vs non-cash basado en snapshots reales de cada servicio
        // IMPORTANTE: El summary incluye TODOS los clientes (activos e inactivos) para cálculos precisos
        const summary = monthlyProcessedClientAnalysis.reduce((acc, client) => {
            acc.totalIncome += client.totalIncome;
            acc.totalLaborCost += client.totalLaborCost;
            acc.totalMargin += client.margin;
            acc.totalHours += client.totalHours;
            acc.totalRealMargin += client.realMargin;
            // Acumular margen con super (suma de los valores individuales ya calculados en processData)
            acc.totalRealMarginWithSuper += client.realMarginWithSuper;
            
            // Calcular cash vs non-cash por servicio individual, no por cliente
            const clientSchedules = periodSchedules.filter(s => s.client_id === client.clientId);
            const clientServiceHoursTotal = clientSchedules.reduce((total, s) => total + hoursFromSchedule(s), 0);
            
            clientSchedules.forEach(schedule => {
                const clientData = clientMap.get(schedule.client_id);
                // CRÍTICO: Usar snapshot si existe, sino usar el actual del cliente
                const effectivePaymentMethod = schedule.billed_payment_method_snapshot || clientData?.payment_method;
                
                const priceData = getPriceForSchedule(schedule, clientData);
                const { base: netIncome } = calculateGST(priceData.rawAmount, priceData.gstType);
                
                // Costo laboral del servicio repartido sobre las horas de los servicios del cliente:
                // la suma de las partes cierra exactamente con el costo laboral del cliente.
                const serviceHours = hoursFromSchedule(schedule);
                const serviceLaborCost = clientServiceHoursTotal > 0
                    ? (serviceHours / clientServiceHoursTotal) * client.totalLaborCost
                    : 0;
                const serviceMargin = netIncome - serviceLaborCost;
                
                if (effectivePaymentMethod === 'cash') {
                    acc.cashIncome += netIncome;
                    acc.cashLaborCost += serviceLaborCost;
                    acc.cashMargin += serviceMargin;
                } else {
                    acc.nonCashIncome += netIncome;
                    acc.invoiceLaborCost += serviceLaborCost;
                    acc.invoiceMargin += serviceMargin;
                }
            });
            
            return acc;
        }, { 
            totalIncome: 0, 
            totalLaborCost: 0, 
            totalMargin: 0, 
            totalHours: 0, 
            totalRealMargin: 0,
            totalRealMarginWithSuper: 0,
            cashIncome: 0, 
            nonCashIncome: 0,
            cashLaborCost: 0,
            invoiceLaborCost: 0,
            cashMargin: 0,
            invoiceMargin: 0
        });

        const totalRealProfitPercentage = summary.totalIncome > 0 ? (summary.totalRealMargin / summary.totalIncome) * 100 : 0;
        summary.totalRealProfitPercentage = totalRealProfitPercentage;
        summary.totalRealProfitPercentageWithSuper = summary.totalIncome > 0 ? (summary.totalRealMarginWithSuper / summary.totalIncome) * 100 : 0;
        summary.totalRealMarginPerMonth = filterMode === 'range' ? summary.totalRealMargin / monthsInRange : summary.totalRealMargin;
        summary.totalRealMarginPerMonthWithSuper = filterMode === 'range' ? summary.totalRealMarginWithSuper / monthsInRange : summary.totalRealMarginWithSuper;

        // Se usa el gasto fijo guardado (el mismo que alimenta el reparto de las filas)
        const totalFixedCosts = savedFixedCosts + monthlyTrainingCost.amount + monthlyOperationalCosts;
        const cashRatio = summary.totalIncome > 0 ? summary.cashIncome / summary.totalIncome : 0;
        const invoiceRatio = summary.totalIncome > 0 ? summary.nonCashIncome / summary.totalIncome : 0;
        
        summary.cashFixedCosts = totalFixedCosts * cashRatio;
        summary.invoiceFixedCosts = totalFixedCosts * invoiceRatio;
        summary.cashNetMargin = summary.cashMargin - summary.cashFixedCosts;
        summary.invoiceNetMargin = summary.invoiceMargin - summary.invoiceFixedCosts;
        summary.cashProfitability = summary.cashIncome > 0 ? (summary.cashNetMargin / summary.cashIncome) * 100 : 0;
        summary.invoiceProfitability = summary.nonCashIncome > 0 ? (summary.invoiceNetMargin / summary.nonCashIncome) * 100 : 0;
        // Clientes desactivados: no se muestran en la tabla pero sí cuentan en los totales
        const hiddenInactive = monthlyProcessedClientAnalysis.filter(client => clientMap.get(client.clientId)?.active === false);
        summary.hiddenInactiveCount = hiddenInactive.length;
        summary.hiddenInactiveIncome = hiddenInactive.reduce((sum, c) => sum + c.totalIncome, 0);
        summary.hiddenInactiveLabor = hiddenInactive.reduce((sum, c) => sum + c.totalLaborCost, 0);
        summary.hiddenInactiveRealMargin = hiddenInactive.reduce((sum, c) => sum + (includeSuper ? c.realMarginWithSuper : c.realMargin), 0);

        // El total del pie incluye a todos los clientes del período (también los ocultos),
        // por eso el promedio por servicio usa ese mismo universo.
        const totalServices = monthlyProcessedClientAnalysis.reduce((sum, client) => sum + (client.serviceCount || 0), 0);
        summary.totalRealMarginPerService = totalServices > 0 ? summary.totalRealMargin / totalServices : 0;
        summary.totalRealMarginPerServiceWithSuper = totalServices > 0 ? summary.totalRealMarginWithSuper / totalServices : 0;

        return { clientAnalysis: sortedClientAnalysis, summary, overallTotalFixedCosts: savedFixedCosts };

    }, [selectedPeriod, monthlyProcessedClientAnalysis, sortColumn, sortDirection, savedFixedCosts, monthlyTrainingCost, monthlyOperationalCosts, searchTerm, clients, periodSchedules, includeSuper]);

    const handleSaveFixedCosts = async () => {
        if (filterMode !== 'month' || !selectedMonth) return;
        
        setSavingFixedCosts(true);
        setSaveSuccess(false);
        
        try {
            const existingCosts = allFixedCosts.filter(fc => fc.period === selectedMonth);
            const newestCost = existingCosts.reduce((latest, record) =>
                (record.created_date || '') > (latest.created_date || '') ? record : latest, existingCosts[0]);

            if (newestCost) {
                await FixedCost.update(newestCost.id, {
                    amount: parseFloat(fixedCostInput) || 0
                });
            } else {
                await FixedCost.create({
                    period: selectedMonth,
                    amount: parseFloat(fixedCostInput) || 0
                });
            }

            const newAmount = parseFloat(fixedCostInput) || 0;
            setSavedFixedCosts(newAmount);
            // Recalcular el reparto con el valor recién guardado (las filas deben cuadrar con las tarjetas)
            if (selectedPeriod) processData(selectedPeriod.start, selectedPeriod.end, newAmount, 1);
            setSaveSuccess(true);
            setTimeout(() => setSaveSuccess(false), 3000);

        } catch (err) {
            console.error("Error saving fixed costs:", err);
            setError("Error al guardar los gastos fijos.");
        }
        
        setSavingFixedCosts(false);
    };

    const isNotificationExpired = (sentDate) => {
        if (!sentDate) return true;
        const monthsSince = Math.floor((new Date() - new Date(sentDate)) / (1000 * 60 * 60 * 24 * 30));
        return monthsSince >= 9;
    };

    const getClientSendStatus = (client) => {
        if (!client.current_price_increase_sent_date) {
            return { sent: false, expired: true, monthsSince: null };
        }
        const expired = isNotificationExpired(client.current_price_increase_sent_date);
        const monthsSince = Math.floor((new Date() - new Date(client.current_price_increase_sent_date)) / (1000 * 60 * 60 * 24 * 30));
        return { sent: true, expired, monthsSince };
    };

    const handleOpenSendModal = (clientData) => {
        const client = clients.find(c => c.id === clientData.clientId);
        setSelectedClientForSend({ ...clientData, fullClient: client });
        setSendDate(new Date());
        setSendNotes('');
        setSendModalOpen(true);
    };

    const handleMarkAsSent = async () => {
        if (!selectedClientForSend) return;
        
        try {
            const client = selectedClientForSend.fullClient;
            const currentHistory = client.price_increase_notifications || [];
            const currentUser = await base44.auth.me();
            
            await Client.update(client.id, {
                current_price_increase_sent_date: sendDate.toISOString(),
                current_price_increase_notes: sendNotes,
                price_increase_notifications: [
                    ...currentHistory,
                    {
                        sent_date: sendDate.toISOString(),
                        notes: sendNotes,
                        sent_by_admin: currentUser?.id || 'unknown'
                    }
                ]
            });
            
            setSendModalOpen(false);
            setSelectedClientForSend(null);
            setSendNotes('');
        } catch (error) {
            console.error('Error al marcar como enviado:', error);
        }
    };

    const handleUnmarkSent = async (clientData) => {
        if (!confirm('¿Desmarcar el envío de aumento para este cliente?')) return;
        
        try {
            const client = clients.find(c => c.id === clientData.clientId);
            await Client.update(client.id, {
                current_price_increase_sent_date: null,
                current_price_increase_notes: null
            });
        } catch (error) {
            console.error('Error al desmarcar:', error);
        }
    };

    const handleViewHistory = (clientData) => {
        const client = clients.find(c => c.id === clientData.clientId);
        setSelectedClientForHistory({ ...clientData, fullClient: client });
        setHistoryModalOpen(true);
    };

    const handleToggleSuper = (val) => {
        setIncludeSuper(val);
        try { localStorage.setItem('rentabilidad_includeSuper', val ? 'true' : 'false'); } catch {}
    };

    // periodSuperData: misma base de cálculo que processData (TODAS las work entries del período)
    const periodSuperData = useMemo(() => {
        if (!selectedPeriod) return { totalSuper: 0, superPerHour: 0, totalBase: 0 };
        const periodEntries = allWorkEntries.filter(e => isDateInRange(e.work_date, selectedPeriod.start, selectedPeriod.end));
        // Igual que en processData: sin gasolina y repartido sobre las horas de clientes
        const totalBase = periodEntries
            .filter(e => e.activity !== 'gasolina')
            .reduce((s, e) => s + (e.total_amount || 0), 0);
        const clientHours = monthlyProcessedClientAnalysis.reduce((s, c) => s + (c.totalHours || 0), 0);
        const totalSuper = totalBase * 0.12;
        const superPerHour = clientHours > 0 ? totalSuper / clientHours : 0;
        return { totalSuper, superPerHour, totalBase };
    }, [selectedPeriod, allWorkEntries, monthlyProcessedClientAnalysis]);

    const toggleClientExpand = (clientId) => {
        setExpandedClients(prev => {
            const newSet = new Set(prev);
            if (newSet.has(clientId)) {
                newSet.delete(clientId);
            } else {
                newSet.add(clientId);
            }
            return newSet;
        });
    };

    // Cuando super está activo, redirigir el sort a los campos WithSuper equivalentes
    const effectiveSortColumn = useMemo(() => {
        if (!includeSuper) return sortColumn;
        const superMap = {
            'realMargin': 'realMarginWithSuper',
            'realMarginPerMonth': 'realMarginPerMonthWithSuper',
            'realMarginPerService': 'realMarginPerServiceWithSuper',
            'realProfitPercentage': 'realProfitPercentageWithSuper',
            'totalCostPerHour': 'totalCostPerHourWithSuper',
        };
        return superMap[sortColumn] || sortColumn;
    }, [sortColumn, includeSuper]);

    const getSortIcon = (column) => {
        // Mapear también la columna recibida para comparar correctamente
        const superMap = {
            'realMargin': 'realMarginWithSuper',
            'realMarginPerMonth': 'realMarginPerMonthWithSuper',
            'realMarginPerService': 'realMarginPerServiceWithSuper',
            'realProfitPercentage': 'realProfitPercentageWithSuper',
            'totalCostPerHour': 'totalCostPerHourWithSuper',
        };
        const effectiveColumn = includeSuper ? (superMap[column] || column) : column;
        if (sortColumn !== column && effectiveSortColumn !== effectiveColumn) {
            return <TrendingUp className="w-4 h-4 text-slate-400 opacity-50" />;
        }
        return sortDirection === 'asc' ? 
            <TrendingUp className="w-4 h-4 text-blue-700" /> : 
            <TrendingDown className="w-4 h-4 text-blue-700" />;
    };

    return (
        <div className="space-y-6">
            <Card className="shadow-xl border border-slate-200/60 bg-white/80 backdrop-blur-sm">
                <CardContent className="p-8">
                    <div className="mb-6">
                        <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-3 block">
                            Modo de Filtro
                        </Label>
                        <div className="flex gap-3">
                            <Button
                                variant={filterMode === 'month' ? 'default' : 'outline'}
                                onClick={() => setFilterMode('month')}
                                className="flex-1"
                            >
                                <Calendar className="w-4 h-4 mr-2" />
                                Mes Único
                            </Button>
                            <Button
                                variant={filterMode === 'range' ? 'default' : 'outline'}
                                onClick={() => setFilterMode('range')}
                                className="flex-1"
                            >
                                <Calendar className="w-4 h-4 mr-2" />
                                Rango de Fechas
                            </Button>
                        </div>
                    </div>

                    {filterMode === 'month' ? (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-end">
                            <div className="space-y-3">
                                <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-blue-600" />
                                    Período de Análisis
                                </Label>
                                <Select value={selectedMonth} onValueChange={setSelectedMonth}>
                                    <SelectTrigger className="h-12 text-base border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 font-medium">
                                        <SelectValue placeholder="Selecciona un mes" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {monthOptions.map((month) => (
                                            <SelectItem key={month.value} value={month.value} className="py-3 text-base">
                                                {month.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-3">
                                <Label htmlFor="fixed-costs" className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <PiggyBank className="w-4 h-4 text-orange-600" />
                                    Gastos Fijos del Período
                                </Label>
                                <div className="flex items-center gap-3">
                                    <div className="relative flex-1">
                                        <DollarSign className="absolute left-4 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
                                        <Input
                                            id="fixed-costs"
                                            type="number"
                                            step="0.01"
                                            value={fixedCostInput}
                                            onChange={(e) => setFixedCostInput(e.target.value)}
                                            className="pl-12 h-12 text-base border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 font-medium"
                                            placeholder="0.00"
                                            onWheel={(e) => e.currentTarget.blur()}
                                        />
                                    </div>
                                    <Button 
                                        onClick={handleSaveFixedCosts}
                                        disabled={savingFixedCosts || parseFloat(fixedCostInput) === savedFixedCosts}
                                        size="lg"
                                        className="h-12 px-5 bg-blue-600 hover:bg-blue-700 shadow-md"
                                    >
                                        {savingFixedCosts ? (
                                            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                                        ) : (
                                            <Save className="w-5 h-5" />
                                        )}
                                    </Button>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <GraduationCap className="w-4 h-4 text-purple-600" />
                                    Costo de Entrenamiento
                                </Label>
                                <div className="h-12 bg-purple-50 border-2 border-purple-200 rounded-lg px-4 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <Clock className="w-4 h-4 text-purple-600" />
                                        <span className="text-sm font-medium text-purple-900">
                                            {monthlyTrainingCost.hours.toFixed(2)}h
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <DollarSign className="w-4 h-4 text-purple-600" />
                                        <span className="text-base font-bold text-purple-900">
                                            ${monthlyTrainingCost.amount.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-end">
                            <div className="space-y-3">
                                <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-green-600" />
                                    Fecha Inicial
                                </Label>
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            className="h-12 px-4 justify-start text-left font-medium border-slate-300 hover:border-green-600 hover:bg-slate-50 w-full"
                                        >
                                            <Calendar className="mr-3 h-5 w-5 text-green-600" />
                                            {format(rangeStartDate, 'd MMMM yyyy', { locale: es })}
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <CalendarComponent
                                            mode="single"
                                            selected={rangeStartDate}
                                            onSelect={(date) => date && setRangeStartDate(date)}
                                            disabled={(date) => {
                                                const minDate = startOfDay(new Date(2025, 3, 1)); // 1 abril 2025
                                                const dateToCheck = startOfDay(date);
                                                if (dateToCheck < minDate) return true;
                                                if (date > lastCompletedMonthEnd()) return true;
                                                const dateStr = format(date, 'yyyy-MM');
                                                if (dateStr === '2025-08' || dateStr === '2025-09') return true;
                                                return false;
                                            }}
                                            initialFocus
                                            locale={es}
                                        />
                                    </PopoverContent>
                                </Popover>
                            </div>

                            <div className="space-y-3">
                                <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-blue-600" />
                                    Fecha Final
                                </Label>
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            className="h-12 px-4 justify-start text-left font-medium border-slate-300 hover:border-blue-600 hover:bg-slate-50 w-full"
                                        >
                                            <Calendar className="mr-3 h-5 w-5 text-blue-600" />
                                            {format(rangeEndDate, 'd MMMM yyyy', { locale: es })}
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <CalendarComponent
                                            mode="single"
                                            selected={rangeEndDate}
                                            onSelect={(date) => date && setRangeEndDate(date)}
                                            disabled={(date) => {
                                                if (date > lastCompletedMonthEnd()) return true;
                                                const dateStr = format(date, 'yyyy-MM');
                                                if (dateStr === '2025-08' || dateStr === '2025-09') return true;
                                                return false;
                                            }}
                                            initialFocus
                                            locale={es}
                                        />
                                    </PopoverContent>
                                </Popover>
                            </div>

                            <div className="space-y-3">
                                <Label className="text-sm font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                    <PiggyBank className="w-4 h-4 text-orange-600" />
                                    Gastos Fijos del Rango
                                </Label>
                                <div className="h-12 bg-orange-50 border-2 border-orange-200 rounded-lg px-4 flex items-center justify-between">
                                    <span className="text-xs text-orange-700 font-medium">Total acumulado:</span>
                                    <div className="flex items-center gap-2">
                                        <DollarSign className="w-4 h-4 text-orange-600" />
                                        <span className="text-base font-bold text-orange-900">
                                            ${fixedCostInput.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                    
                    {saveSuccess && (
                        <Alert className="mt-6 border-emerald-200 bg-emerald-50/50 shadow-sm">
                            <CheckCircle className="h-5 w-5 text-emerald-600" />
                            <AlertDescription className="text-emerald-800 font-medium">
                                Gastos fijos guardados exitosamente.
                            </AlertDescription>
                        </Alert>
                    )}
                </CardContent>
            </Card>

            {selectedPeriod && isLoadingPeriod && (
                <div className="p-10 flex items-center justify-center">
                    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-700"></div>
                </div>
            )}

            {selectedPeriod && !isLoadingPeriod && (
                <>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <Card className="shadow-lg border border-emerald-200/60 bg-gradient-to-br from-emerald-50 to-white">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-semibold text-emerald-800 uppercase tracking-wide flex items-center gap-2">
                                    <DollarSign className="w-4 h-4" />
                                    Ingresos Totales
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <p className="text-4xl font-bold text-emerald-900 tracking-tight">${profitabilityData.summary.totalIncome.toFixed(2)}</p>
                                <p className="text-xs text-emerald-700 mt-1 font-medium">Base (sin GST)</p>
                                <div className="mt-3 pt-3 border-t border-emerald-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-emerald-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-emerald-900">${(profitabilityData.summary.cashIncome || 0).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-emerald-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-emerald-900">${(profitabilityData.summary.nonCashIncome || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="shadow-lg border border-rose-200/60 bg-gradient-to-br from-rose-50 to-white">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-semibold text-rose-800 uppercase tracking-wide flex items-center gap-2">
                                    <Users className="w-4 h-4" />
                                    Costo Laboral
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <p className="text-4xl font-bold text-rose-900 tracking-tight">${profitabilityData.summary.totalLaborCost.toFixed(2)}</p>
                                <p className="text-xs text-rose-700 mt-1 font-medium">Mano de Obra Directa</p>
                                <div className="mt-3 pt-3 border-t border-rose-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-green-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-green-900">${(profitabilityData.summary.cashLaborCost || 0).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-blue-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-blue-900">${(profitabilityData.summary.invoiceLaborCost || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className={`shadow-lg border ${profitabilityData.summary.totalMargin >= 0 ? 'border-blue-200/60 bg-gradient-to-br from-blue-50 to-white' : 'border-orange-200/60 bg-gradient-to-br from-orange-50 to-white'}`}>
                            <CardHeader className="pb-3">
                                <CardTitle className={`text-sm font-semibold uppercase tracking-wide flex items-center gap-2 ${profitabilityData.summary.totalMargin >= 0 ? 'text-blue-800' : 'text-orange-800'}`}>
                                    <BarChart className="w-4 h-4" />
                                    Margen Bruto
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <p className={`text-4xl font-bold tracking-tight ${profitabilityData.summary.totalMargin >= 0 ? 'text-blue-900' : 'text-orange-900'}`}>
                                    ${profitabilityData.summary.totalMargin.toFixed(2)}
                                </p>
                                <p className={`text-xs mt-1 font-medium ${profitabilityData.summary.totalMargin >= 0 ? 'text-blue-700' : 'text-orange-700'}`}>
                                    Antes de Gastos Fijos
                                </p>
                                <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-green-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-green-900">${(profitabilityData.summary.cashMargin || 0).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-blue-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-blue-900">${(profitabilityData.summary.invoiceMargin || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <Card className="shadow-lg border border-orange-200/60 bg-gradient-to-br from-orange-50 to-white">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-semibold text-orange-800 uppercase tracking-wide flex items-center gap-2">
                                    <PiggyBank className="w-4 h-4" />
                                    Gastos Fijos Totales
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <p className="text-4xl font-bold text-orange-900 tracking-tight">${(savedFixedCosts + monthlyTrainingCost.amount + monthlyOperationalCosts).toFixed(2)}</p>
                                <p className="text-xs text-orange-700 mt-1 font-medium">
                                    Fijos: ${savedFixedCosts.toFixed(2)} + TRN: ${monthlyTrainingCost.amount.toFixed(2)} + OP: ${monthlyOperationalCosts.toFixed(2)}
                                </p>
                                <div className="mt-3 pt-3 border-t border-orange-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-green-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-green-900">${(profitabilityData.summary.cashFixedCosts || 0).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-blue-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-blue-900">${(profitabilityData.summary.invoiceFixedCosts || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className={`shadow-lg border ${profitabilityData.summary.totalRealMargin >= 0 ? 'border-emerald-200/60 bg-gradient-to-br from-emerald-50 to-white' : 'border-rose-200/60 bg-gradient-to-br from-rose-50 to-white'}`}>
                            <CardHeader className="pb-3">
                                <CardTitle className={`text-sm font-semibold uppercase tracking-wide flex items-center gap-2 ${profitabilityData.summary.totalRealMargin >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                                    <Target className="w-4 h-4" />
                                    Margen Neto Real
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <p className={`text-4xl font-bold tracking-tight ${profitabilityData.summary.totalRealMargin >= 0 ? 'text-emerald-900' : 'text-rose-900'}`}>
                                    ${profitabilityData.summary.totalRealMargin.toFixed(2)}
                                </p>
                                <p className={`text-xs mt-1 font-medium ${profitabilityData.summary.totalRealMargin >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                    Después de Gastos Fijos
                                </p>
                                <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-green-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-green-900">${(profitabilityData.summary.cashNetMargin || 0).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-blue-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-blue-900">${(profitabilityData.summary.invoiceNetMargin || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className={`shadow-lg border ${profitabilityData.summary.totalRealProfitPercentage >= 0 ? 'border-emerald-200/60 bg-gradient-to-br from-emerald-50 to-white' : 'border-rose-200/60 bg-gradient-to-br from-rose-50 to-white'}`}>
                            <CardHeader className="pb-3">
                                <CardTitle className={`text-sm font-semibold uppercase tracking-wide flex items-center gap-2 ${profitabilityData.summary.totalRealProfitPercentage >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                                    <TrendingUp className="w-4 h-4"/>
                                    Rentabilidad Real
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="flex items-baseline gap-2">
                                    <p className={`text-4xl font-bold tracking-tight ${profitabilityData.summary.totalRealProfitPercentage >= 0 ? 'text-emerald-900' : 'text-rose-900'}`}>
                                        {profitabilityData.summary.totalRealProfitPercentage.toFixed(1)}%
                                    </p>
                                    {profitabilityData.summary.totalRealProfitPercentage >= 0 ? (
                                        <TrendingUp className="w-6 h-6 text-emerald-700" />
                                    ) : (
                                        <TrendingDown className="w-6 h-6 text-rose-700" />
                                    )}
                                </div>
                                <p className={`text-xs mt-1 font-medium ${profitabilityData.summary.totalRealProfitPercentage >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                    Margen sobre Ingresos
                                </p>
                                <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-green-700 font-medium">💵 Cash:</span>
                                        <span className="text-sm font-bold text-green-900">{(profitabilityData.summary.cashProfitability || 0).toFixed(1)}%</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-blue-700 font-medium">📄 Factura:</span>
                                        <span className="text-sm font-bold text-blue-900">{(profitabilityData.summary.invoiceProfitability || 0).toFixed(1)}%</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Buscador y Filtros */}
                    <Card className="shadow-md border border-slate-200/60 bg-white/80 backdrop-blur-sm">
                        <CardContent className="p-6 space-y-4">
                            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                                <div className="flex flex-wrap items-center gap-4">
                                    <div className="flex items-center gap-3">
                                        <Switch
                                            id="hide-sent"
                                            checked={hideSentClients}
                                            onCheckedChange={setHideSentClients}
                                        />
                                        <Label htmlFor="hide-sent" className="text-sm font-semibold text-slate-700 cursor-pointer flex items-center gap-2">
                                            {hideSentClients ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            Ocultar clientes con aumento enviado
                                        </Label>
                                    </div>
                                    <div className="flex items-center gap-3 border-l border-slate-200 pl-4">
                                        <Switch
                                            id="include-super"
                                            checked={includeSuper}
                                            onCheckedChange={handleToggleSuper}
                                        />
                                        <Label htmlFor="include-super" className={`text-sm font-semibold cursor-pointer flex items-center gap-2 ${includeSuper ? 'text-orange-700' : 'text-slate-500'}`}>
                                            <TrendingUp className="w-4 h-4" />
                                            Incluir Superannuation (12%)
                                            {includeSuper && periodSuperData.totalSuper > 0 && (
                                                <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full font-bold">
                                                    ${periodSuperData.totalSuper.toFixed(0)} total
                                                </span>
                                            )}
                                        </Label>
                                    </div>
                                </div>
                                {/* FIX #11: contador de clientes visibles */}
                                <div className="flex items-center gap-3">
                                    <div className="text-xs text-slate-500 bg-slate-100 px-3 py-2 rounded-lg">
                                        {profitabilityData.clientAnalysis.length} cliente(s)
                                        {(hideSentClients || searchTerm) && ` de ${monthlyProcessedClientAnalysis.length} total`}
                                    </div>
                                    <div className="text-xs text-slate-500 bg-slate-100 px-3 py-2 rounded-lg">
                                        Los envíos se resetean automáticamente después de 9 meses
                                    </div>
                                </div>
                            </div>
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
                                <Input
                                    type="text"
                                    placeholder="Buscar cliente..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="pl-12 h-12 text-base border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                                />
                            </div>
                        </CardContent>
                    </Card>

                    {/* Gastos Operativos Detallados */}
                    <Card className="shadow-xl border border-orange-200/60 bg-gradient-to-br from-orange-50 to-white">
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2 text-orange-900">
                                <Briefcase className="w-5 h-5" />
                                Gastos Operativos Detallados ({format(selectedPeriod.start, 'd MMM yyyy', { locale: es })} - {format(selectedPeriod.end, 'd MMM yyyy', { locale: es })})
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {monthlyOperationalCostsDetails.length > 0 ? (
                                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                    <Table>
                                        <TableHeader className="bg-orange-100">
                                            <TableRow>
                                                <TableHead className="font-bold text-orange-900">Cliente Operativo</TableHead>
                                                <TableHead className="text-center font-bold text-orange-900">Horas</TableHead>
                                                <TableHead className="text-right font-bold text-orange-900">Costo Laboral</TableHead>
                                                <TableHead className="text-right font-bold text-orange-900">Valor/Hora</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {monthlyOperationalCostsDetails.map(data => {
                                                const valuePerHour = data.totalHours > 0 ? data.totalLaborCost / data.totalHours : 0;
                                                return (
                                                    <TableRow key={data.clientId} className="hover:bg-orange-50/50">
                                                        <TableCell className="font-semibold">{data.clientName}</TableCell>
                                                        <TableCell className="text-center text-slate-700">{data.totalHours.toFixed(2)}h</TableCell>
                                                        <TableCell className="text-right text-orange-700 font-bold">${data.totalLaborCost.toFixed(2)}</TableCell>
                                                        <TableCell className="text-right text-slate-700">${valuePerHour.toFixed(2)}/h</TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                </div>
                            ) : (
                                <div className="text-center py-8 text-slate-500">
                                    <Briefcase className="w-12 h-12 mx-auto mb-3 opacity-30" />
                                    <p>No hay gastos operativos en este período</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {profitabilityData.summary.hiddenInactiveCount > 0 && (
                        <div className="flex items-start gap-3 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                            <EyeOff className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
                            <span>
                                Los totales incluyen <strong>{profitabilityData.summary.hiddenInactiveCount} cliente(s) desactivado(s)</strong> que no se muestran en la tabla:
                                ingresos ${profitabilityData.summary.hiddenInactiveIncome.toFixed(2)} ·
                                costo laboral ${profitabilityData.summary.hiddenInactiveLabor.toFixed(2)} ·
                                margen neto ${profitabilityData.summary.hiddenInactiveRealMargin.toFixed(2)}.
                            </span>
                        </div>
                    )}

                    <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                        <Table>
                            <TableHeader className="sticky top-0 bg-slate-100/95 backdrop-blur-sm z-10 border-b-2 border-slate-200">
                                <TableRow>
                                    <TableHead 
                                        className="min-w-[150px] cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700 py-4"
                                        onClick={() => handleSort('clientName')}
                                    >
                                        <div className="flex items-center gap-2">
                                            Cliente
                                            {getSortIcon('clientName')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-center cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('serviceCount')}
                                    >
                                        <div className="flex items-center justify-center gap-2">
                                            Servicios
                                            {getSortIcon('serviceCount')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-center cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('totalHours')}
                                    >
                                        <div className="flex items-center justify-center gap-2">
                                            Horas Acum.
                                            {getSortIcon('totalHours')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700 bg-blue-50"
                                        onClick={() => handleSort('incomePerHour')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Valor Venta/Hora
                                            {getSortIcon('incomePerHour')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700 bg-orange-50"
                                        onClick={() => handleSort('totalCostPerHour')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Costo Total/Hora
                                            {getSortIcon('totalCostPerHour')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('totalIncome')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Ingresos Acum.
                                            {getSortIcon('totalIncome')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('totalLaborCost')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Costo Laboral Acum.
                                            {getSortIcon('totalLaborCost')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('margin')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Margen Bruto Acum.
                                            {getSortIcon('margin')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('distributedFixedCost')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Gasto Fijo Acum.
                                            {getSortIcon('distributedFixedCost')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('realMargin')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Margen Neto
                                            {getSortIcon('realMargin')}
                                        </div>
                                    </TableHead>
                                    {filterMode === 'range' && (
                                        <TableHead 
                                            className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700 bg-purple-50"
                                            onClick={() => handleSort('realMarginPerMonth')}
                                        >
                                            <div className="flex items-center justify-end gap-2">
                                                Margen Neto/Mes
                                                {getSortIcon('realMarginPerMonth')}
                                            </div>
                                        </TableHead>
                                    )}
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700 bg-blue-50"
                                        onClick={() => handleSort('realMarginPerService')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            Margen Neto/Servicio
                                            {getSortIcon('realMarginPerService')}
                                        </div>
                                    </TableHead>
                                    <TableHead 
                                        className="text-right cursor-pointer hover:bg-slate-200/50 select-none font-bold text-slate-700"
                                        onClick={() => handleSort('realProfitPercentage')}
                                    >
                                        <div className="flex items-center justify-end gap-2">
                                            % Rent. Real
                                            {getSortIcon('realProfitPercentage')}
                                        </div>
                                    </TableHead>
                                    <TableHead className="text-center font-bold text-slate-700 bg-yellow-50">
                                        <div className="flex items-center justify-center gap-2">
                                            <Send className="w-4 h-4" />
                                            Aumento Enviado
                                        </div>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(() => {
                                    // FIX #5: precalcular Map para evitar clients.find en cada fila
                                    const clientMap = new Map(clients.map(c => [c.id, c]));
                                    const filtered = profitabilityData.clientAnalysis.filter(data => {
                                        if (!hideSentClients) return true;
                                        const client = clientMap.get(data.clientId);
                                        const status = getClientSendStatus(client);
                                        return !status.sent || status.expired;
                                    });
                                    return filtered.map(data => {
                                        const client = clientMap.get(data.clientId);
                                        const sendStatus = getClientSendStatus(client);
                                        const isExpanded = expandedClients.has(data.clientId);

                                        // Datos para la fila expandida
                                        const clientSchedules = periodSchedules.filter(s => s.client_id === data.clientId);
                                        const clientWorkEntries = allWorkEntries.filter(we => 
                                            we.client_id === data.clientId &&
                                            isDateInRange(we.work_date, selectedPeriod.start, selectedPeriod.end)
                                        );

                                        // FIX #10: calcular colSpan dinámico según filterMode
                                        const colSpanCount = filterMode === 'range' ? 14 : 13;
                                        return (
                                            <React.Fragment key={data.clientId}>
                                                <TableRow className={`hover:bg-slate-50/50 transition-colors border-b border-slate-100 ${sendStatus.sent && !sendStatus.expired ? 'bg-green-50/30' : ''}`}>
                                                    <TableCell className="font-semibold text-slate-900 py-4">
                                                        <div className="flex items-center gap-2">
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => toggleClientExpand(data.clientId)}
                                                                className="h-6 w-6 p-0"
                                                            >
                                                                {isExpanded ? (
                                                                    <ChevronDown className="w-4 h-4 text-slate-600" />
                                                                ) : (
                                                                    <ChevronRight className="w-4 h-4 text-slate-600" />
                                                                )}
                                                            </Button>
                                                            <span>{data.clientName}</span>
                                                        </div>
                                                    </TableCell>
                                                <TableCell className="text-center text-slate-700">{data.serviceCount}</TableCell>
                                                <TableCell className="text-center font-medium text-slate-800">{data.totalHours.toFixed(2)}h</TableCell>
                                                <TableCell className="text-right font-bold text-blue-700 bg-blue-50">${data.incomePerHour.toFixed(2)}/h</TableCell>
                                                <TableCell className="text-right font-bold text-orange-700 bg-orange-50">
                                                    <TooltipProvider>
                                                        <Tooltip>
                                                            <TooltipTrigger asChild>
                                                                <div className="cursor-help">
                                                                    ${(includeSuper ? data.totalCostPerHourWithSuper : data.totalCostPerHour).toFixed(2)}/h
                                                                </div>
                                                            </TooltipTrigger>
                                                            <TooltipContent className="bg-slate-900 text-white p-3">
                                                                <div className="space-y-1">
                                                                    <p className="text-sm font-semibold">Desglose por hora:</p>
                                                                    <p className="text-xs">Mano de obra: ${data.laborCostPerHour.toFixed(2)}/h</p>
                                                                    <p className="text-xs">Gastos fijos: ${data.fixedCostPerHour.toFixed(2)}/h</p>
                                                                    {includeSuper && <p className="text-xs text-orange-300">Super (12%): ${data.superCostPerHour.toFixed(2)}/h</p>}
                                                                    <p className="text-xs border-t border-slate-600 pt-1 mt-1 font-semibold">
                                                                        Total: ${(includeSuper ? data.totalCostPerHourWithSuper : data.totalCostPerHour).toFixed(2)}/h
                                                                    </p>
                                                                </div>
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    </TooltipProvider>
                                                </TableCell>
                                                <TableCell className="text-right font-semibold text-emerald-700">${data.totalIncome.toFixed(2)}</TableCell>
                                                <TableCell className="text-right font-semibold text-rose-700">${data.totalLaborCost.toFixed(2)}</TableCell>
                                                <TableCell className={`text-right font-semibold ${data.margin > 0 ? 'text-blue-700' : 'text-orange-700'}`}>${data.margin.toFixed(2)}</TableCell>
                                                <TableCell className="text-right text-slate-600 font-medium">
                                                    {includeSuper
                                                        ? <span>(${data.distributedFixedCost.toFixed(2)}) <span className="text-orange-500 text-xs">+${data.distributedSuper.toFixed(2)}S</span></span>
                                                        : `($${data.distributedFixedCost.toFixed(2)})`
                                                    }
                                                </TableCell>
                                                {(() => {
                                                    const rm = includeSuper ? data.realMarginWithSuper : data.realMargin;
                                                    const rmpm = includeSuper ? data.realMarginPerMonthWithSuper : data.realMarginPerMonth;
                                                    const rmps = includeSuper ? data.realMarginPerServiceWithSuper : data.realMarginPerService;
                                                    const rpp = includeSuper ? data.realProfitPercentageWithSuper : data.realProfitPercentage;
                                                    return (<>
                                                        <TableCell className={`text-right font-bold text-lg ${rm > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>${rm.toFixed(2)}</TableCell>
                                                        {filterMode === 'range' && (
                                                            <TableCell className={`text-right font-bold bg-purple-50 ${rmpm > 0 ? 'text-purple-700' : 'text-rose-700'}`}>
                                                                ${rmpm.toFixed(2)}
                                                            </TableCell>
                                                        )}
                                                        <TableCell className={`text-right font-bold bg-blue-50 ${rmps > 0 ? 'text-blue-700' : 'text-rose-700'}`}>
                                                            ${rmps.toFixed(2)}
                                                        </TableCell>
                                                        <TableCell className={`text-right font-bold ${rpp > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                            {rpp === null ? (
                                                                <span className="text-xs font-medium text-slate-400">Sin ingresos</span>
                                                            ) : (
                                                                <div className="flex items-center justify-end gap-2">
                                                                    {rpp > 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                                                                    <span className="text-base">{rpp.toFixed(1)}%</span>
                                                                </div>
                                                            )}
                                                        </TableCell>
                                                    </>);
                                                })()}
                                                <TableCell className="text-center bg-yellow-50">
                                                    <div className="flex items-center justify-center gap-2">
                                                        {sendStatus.sent && !sendStatus.expired ? (
                                                            <div className="flex items-center gap-1">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    onClick={() => handleViewHistory(data)}
                                                                    className="h-auto py-0.5 px-1 hover:bg-green-100"
                                                                >
                                                                    <div className="flex items-center gap-1 text-green-700">
                                                                        <CheckCircle className="w-3.5 h-3.5" />
                                                                        <span className="text-xs font-semibold">
                                                                            {format(new Date(client.current_price_increase_sent_date), 'd MMM', { locale: es })}
                                                                        </span>
                                                                        <span className="text-xs text-slate-500">
                                                                            ({sendStatus.monthsSince}m)
                                                                        </span>
                                                                    </div>
                                                                </Button>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    onClick={() => handleUnmarkSent(data)}
                                                                    className="h-6 w-6 p-0"
                                                                >
                                                                    <X className="w-3 h-3 text-red-600" />
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <div className="flex items-center gap-1">
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    onClick={() => handleOpenSendModal(data)}
                                                                    className="h-7 px-2 text-xs"
                                                                >
                                                                    <Send className="w-3 h-3 mr-1" />
                                                                    Marcar
                                                                </Button>
                                                                {client?.price_increase_notifications?.length > 0 && (
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        onClick={() => handleViewHistory(data)}
                                                                        className="h-6 w-6 p-0"
                                                                    >
                                                                        <History className="w-3 h-3 text-slate-600" />
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                            
                                            {/* Fila expandida con detalles */}
                                            {isExpanded && (
                                                <TableRow>
                                                    <TableCell colSpan={colSpanCount} className="bg-slate-50 p-6">
                                                        <div className="space-y-6">
                                                            {/* Servicios Facturados */}
                                                            <div>
                                                                <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                                                                    <Calendar className="w-4 h-4 text-blue-600" />
                                                                    Servicios Facturados ({clientSchedules.length})
                                                                </h4>
                                                                {clientSchedules.length > 0 ? (
                                                                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                                                                        <Table>
                                                                            <TableHeader className="bg-slate-100">
                                                                                <TableRow>
                                                                                    <TableHead className="text-xs">Fecha</TableHead>
                                                                                    <TableHead className="text-xs">Hora</TableHead>
                                                                                    <TableHead className="text-xs">Limpiadores</TableHead>
                                                                                    <TableHead className="text-right text-xs">Valor</TableHead>
                                                                                    <TableHead className="text-right text-xs">Horas</TableHead>
                                                                                    <TableHead className="text-xs">GST</TableHead>
                                                                                    <TableHead className="text-xs">Pago</TableHead>
                                                                                </TableRow>
                                                                            </TableHeader>
                                                                            <TableBody>
                                                                                {[...clientSchedules].sort((a, b) => new Date(b.start_time) - new Date(a.start_time)).map((schedule) => {
                                                                                   const priceData = getPriceForSchedule(schedule, client);
                                                                                   const { base: netIncome } = calculateGST(priceData.rawAmount, priceData.gstType);
                                                                                   const serviceHours = (() => {
                                                                                        if (schedule.cleaner_schedules && Array.isArray(schedule.cleaner_schedules)) {
                                                                                            return schedule.cleaner_schedules.reduce((total, cs) => {
                                                                                                const start = new Date(cs.start_time.endsWith('Z') ? cs.start_time : `${cs.start_time}Z`);
                                                                                                const end = new Date(cs.end_time.endsWith('Z') ? cs.end_time : `${cs.end_time}Z`);
                                                                                                return total + ((end - start) / (1000 * 60 * 60));
                                                                                            }, 0);
                                                                                        } else {
                                                                                            const start = new Date(schedule.start_time.endsWith('Z') ? schedule.start_time : `${schedule.start_time}Z`);
                                                                                            const end = new Date(schedule.end_time.endsWith('Z') ? schedule.end_time : `${schedule.end_time}Z`);
                                                                                            return (end - start) / (1000 * 60 * 60);
                                                                                        }
                                                                                    })();
                                                                                    const paymentMethod = schedule.billed_payment_method_snapshot || client?.payment_method || 'N/A';
                                                                                    
                                                                                    // Extraer solo la fecha y parsear en hora local (evitar desfase UTC)
                                                                                    const serviceDate = extractDateOnly(schedule.start_time);
                                                                                    const [year, month, day] = serviceDate.split('-');
                                                                                    const localDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));

                                                                                    // Los start_time/end_time están almacenados en hora local (sin Z),
                                                                                    // leer la hora directamente del string para evitar conversión UTC
                                                                                    const fmtLocalTime = (dtStr) => {
                                                                                        // dtStr format: "2026-06-25T14:15:00.000" — hora ya en Melbourne
                                                                                        const timePart = dtStr.substring(11, 16); // "14:15"
                                                                                        return timePart;
                                                                                    };
                                                                                    // Usar la fecha directamente del string (ya en hora local)
                                                                                    const [my, mm, md] = schedule.start_time.substring(0, 10).split('-');
                                                                                    const melbLocalDate = new Date(parseInt(my), parseInt(mm) - 1, parseInt(md));

                                                                                   return (
                                                                                       <TableRow key={schedule.id} className="text-xs hover:bg-slate-50">
                                                                                           <TableCell>{format(melbLocalDate, 'd MMM yyyy', { locale: es })}</TableCell>
                                                                                           <TableCell className="text-slate-600">
                                                                                               {fmtLocalTime(schedule.start_time)} - {fmtLocalTime(schedule.end_time)}
                                                                                           </TableCell>
                                                                                            <TableCell className="text-slate-700">{schedule.cleaner_ids?.length || 0}</TableCell>
                                                                                            <TableCell className="text-right font-bold text-green-700">${netIncome.toFixed(2)}</TableCell>
                                                                                            <TableCell className="text-right">{serviceHours.toFixed(2)}h</TableCell>
                                                                                            <TableCell>
                                                                                                <Badge variant="outline" className="text-[10px] px-1 py-0">
                                                                                                    {priceData.gstType === 'inclusive' ? 'Inc' : priceData.gstType === 'exclusive' ? 'Exc' : 'N/A'}
                                                                                                </Badge>
                                                                                            </TableCell>
                                                                                            <TableCell>
                                                                                                <Badge variant="outline" className="text-[10px] px-1 py-0">
                                                                                                    {paymentMethod === 'cash' ? '💵' : '📄'}
                                                                                                </Badge>
                                                                                            </TableCell>
                                                                                        </TableRow>
                                                                                    );
                                                                                })}
                                                                            </TableBody>
                                                                        </Table>
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-center py-4 text-slate-500 text-xs border border-slate-200 rounded-lg bg-white">
                                                                        No hay servicios facturados
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Work Entries */}
                                                            <div>
                                                                <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                                                                    <Users className="w-4 h-4 text-orange-600" />
                                                                    Entradas de Trabajo ({clientWorkEntries.length})
                                                                </h4>
                                                                {clientWorkEntries.length > 0 ? (
                                                                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                                                                        <Table>
                                                                            <TableHeader className="bg-slate-100">
                                                                                <TableRow>
                                                                                    <TableHead className="text-xs">Fecha</TableHead>
                                                                                    <TableHead className="text-xs">Limpiador</TableHead>
                                                                                    <TableHead className="text-xs">Actividad</TableHead>
                                                                                    <TableHead className="text-right text-xs">Horas</TableHead>
                                                                                    <TableHead className="text-right text-xs">Tarifa/h</TableHead>
                                                                                    <TableHead className="text-right text-xs">Total</TableHead>
                                                                                    <TableHead className="text-center text-xs">Facturada</TableHead>
                                                                                </TableRow>
                                                                            </TableHeader>
                                                                            <TableBody>
                                                                                {[...clientWorkEntries].sort((a, b) => b.work_date.localeCompare(a.work_date) || (a.cleaner_name || '').localeCompare(b.cleaner_name || '')).map((we) => {
                                                                                    // Extraer solo la fecha y parsear en hora local (evitar desfase UTC)
                                                                                    const workDateOnly = extractDateOnly(we.work_date);
                                                                                    const [year, month, day] = workDateOnly.split('-');
                                                                                    const localDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                                                                                    
                                                                                    return (
                                                                                    <TableRow key={we.id} className="text-xs hover:bg-slate-50">
                                                                                        <TableCell>{format(localDate, 'd MMM yyyy', { locale: es })}</TableCell>
                                                                                        <TableCell className="text-slate-700">{we.cleaner_name}</TableCell>
                                                                                        <TableCell>
                                                                                            <Badge variant="outline" className="text-[10px] px-1 py-0">
                                                                                                {we.activity}
                                                                                            </Badge>
                                                                                        </TableCell>
                                                                                        <TableCell className="text-right">{we.hours.toFixed(2)}h</TableCell>
                                                                                        <TableCell className="text-right">${we.hourly_rate.toFixed(2)}</TableCell>
                                                                                        <TableCell className="text-right font-bold text-orange-700">${we.total_amount.toFixed(2)}</TableCell>
                                                                                        <TableCell className="text-center">
                                                                                            {we.invoiced ? (
                                                                                                <CheckCircle className="w-3 h-3 text-green-600 mx-auto" />
                                                                                            ) : (
                                                                                                <Clock className="w-3 h-3 text-orange-600 mx-auto" />
                                                                                            )}
                                                                                        </TableCell>
                                                                                    </TableRow>
                                                                                    );
                                                                                })}
                                                                            </TableBody>
                                                                        </Table>
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-center py-4 text-slate-500 text-xs border border-slate-200 rounded-lg bg-white">
                                                                        No hay entradas de trabajo
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            )}
                                        </React.Fragment>
                                        );
                                    });
                                })()}
                            </TableBody>
                            <tfoot>
                                <TableRow className="bg-gradient-to-r from-slate-100 to-slate-50 font-bold text-slate-900 sticky bottom-0 border-t-2 border-slate-300">
                                    <TableCell colSpan="2" className="text-right text-xl py-5">TOTAL</TableCell>
                                    <TableCell className="text-center text-xl">{profitabilityData.summary.totalHours.toFixed(2)}h</TableCell>
                                    <TableCell className="text-right text-xl text-blue-800 bg-blue-50">
                                        ${(profitabilityData.summary.totalHours > 0 ? profitabilityData.summary.totalIncome / profitabilityData.summary.totalHours : 0).toFixed(2)}/h
                                    </TableCell>
                                    <TableCell className="text-right text-xl text-orange-800 bg-orange-50">
                                        {(() => {
                                            const th = profitabilityData.summary.totalHours;
                                            const laborPh = th > 0 ? profitabilityData.summary.totalLaborCost / th : 0;
                                            const fixedPh = th > 0 ? (savedFixedCosts + monthlyTrainingCost.amount + monthlyOperationalCosts) / th : 0;
                                            const superPh = includeSuper && th > 0 ? periodSuperData.totalSuper / th : 0;
                                            const totalPh = laborPh + fixedPh + superPh;
                                            return (
                                                <TooltipProvider>
                                                    <Tooltip>
                                                        <TooltipTrigger asChild>
                                                            <div className="cursor-help">${totalPh.toFixed(2)}/h</div>
                                                        </TooltipTrigger>
                                                        <TooltipContent className="bg-slate-900 text-white p-3">
                                                            <div className="space-y-1">
                                                                <p className="text-sm font-semibold">Desglose promedio por hora:</p>
                                                                <p className="text-xs">Mano de obra: ${laborPh.toFixed(2)}/h</p>
                                                                <p className="text-xs">Gastos fijos: ${fixedPh.toFixed(2)}/h</p>
                                                                {includeSuper && <p className="text-xs text-orange-300">Super (12%): ${superPh.toFixed(2)}/h</p>}
                                                                <p className="text-xs border-t border-slate-600 pt-1 mt-1 font-semibold">Total: ${totalPh.toFixed(2)}/h</p>
                                                            </div>
                                                        </TooltipContent>
                                                    </Tooltip>
                                                </TooltipProvider>
                                            );
                                        })()}
                                    </TableCell>
                                    <TableCell className="text-right text-xl text-emerald-800">${profitabilityData.summary.totalIncome.toFixed(2)}</TableCell>
                                    <TableCell className="text-right text-xl text-rose-800">${profitabilityData.summary.totalLaborCost.toFixed(2)}</TableCell>
                                    <TableCell className={`text-right text-xl ${profitabilityData.summary.totalMargin > 0 ? 'text-blue-800' : 'text-orange-800'}`}>${profitabilityData.summary.totalMargin.toFixed(2)}</TableCell>
                                    <TableCell className="text-right text-xl text-slate-700">
                                        {includeSuper
                                            ? <span>(${(savedFixedCosts + monthlyTrainingCost.amount + monthlyOperationalCosts).toFixed(2)}) <span className="text-orange-500 text-sm">+${periodSuperData.totalSuper.toFixed(0)}S</span></span>
                                            : `($${(savedFixedCosts + monthlyTrainingCost.amount + monthlyOperationalCosts).toFixed(2)})`
                                        }
                                    </TableCell>
                                    {(() => {
                                       // Usar los valores pre-calculados del summary (suma de valores individuales por cliente)
                                       // Esto garantiza consistencia: footer = suma de filas visibles
                                       const trm = includeSuper ? profitabilityData.summary.totalRealMarginWithSuper : profitabilityData.summary.totalRealMargin;
                                       const trmpm = includeSuper ? profitabilityData.summary.totalRealMarginPerMonthWithSuper : profitabilityData.summary.totalRealMarginPerMonth;
                                       const trmps = includeSuper ? profitabilityData.summary.totalRealMarginPerServiceWithSuper : profitabilityData.summary.totalRealMarginPerService;
                                       const trpp = includeSuper ? profitabilityData.summary.totalRealProfitPercentageWithSuper : profitabilityData.summary.totalRealProfitPercentage;
                                       return (<>
                                           <TableCell className={`text-right text-xl ${trm > 0 ? 'text-emerald-800' : 'text-rose-800'}`}>${trm.toFixed(2)}</TableCell>
                                           {filterMode === 'range' && (
                                               <TableCell className={`text-right text-xl bg-purple-50 ${trmpm > 0 ? 'text-purple-800' : 'text-rose-800'}`}>
                                                   ${trmpm.toFixed(2)}
                                               </TableCell>
                                           )}
                                           <TableCell className={`text-right text-xl bg-blue-50 ${trmps > 0 ? 'text-blue-800' : 'text-rose-800'}`}>
                                               ${trmps.toFixed(2)}
                                           </TableCell>
                                           <TableCell className={`text-right text-xl ${trpp > 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                                               <div className="flex items-center justify-end gap-2">
                                                   {trpp > 0 ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
                                                   {trpp.toFixed(1)}%
                                               </div>
                                           </TableCell>
                                       </>);
                                    })()}
                                    <TableCell className="text-center bg-yellow-50"></TableCell>
                                </TableRow>
                            </tfoot>
                        </Table>
                    </div>

                    {/* Modal para marcar como enviado */}
                    <Dialog open={sendModalOpen} onOpenChange={setSendModalOpen}>
                        <DialogContent className="sm:max-w-[500px]">
                            <DialogHeader>
                                <DialogTitle className="text-xl font-bold flex items-center gap-2">
                                    <Send className="w-5 h-5 text-blue-600" />
                                    Marcar Aumento como Enviado
                                </DialogTitle>
                                <DialogDescription>
                                    Cliente: <span className="font-semibold">{selectedClientForSend?.clientName}</span>
                                </DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4 py-4">
                                <div className="space-y-2">
                                    <Label className="text-sm font-semibold">Fecha de Envío</Label>
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <Button variant="outline" className="w-full justify-start text-left">
                                                <Calendar className="mr-2 h-4 w-4" />
                                                {format(sendDate, 'd MMMM yyyy', { locale: es })}
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0" align="start">
                                            <CalendarComponent
                                                mode="single"
                                                selected={sendDate}
                                                onSelect={(date) => date && setSendDate(date)}
                                                disabled={(date) => date > new Date()}
                                                initialFocus
                                                locale={es}
                                            />
                                        </PopoverContent>
                                    </Popover>
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-sm font-semibold">Notas (Opcional)</Label>
                                    <Textarea
                                        placeholder="Ej: Enviado por email, Conversación telefónica, etc."
                                        value={sendNotes}
                                        onChange={(e) => setSendNotes(e.target.value)}
                                        rows={3}
                                    />
                                </div>
                            </div>
                            <DialogFooter>
                                <Button variant="outline" onClick={() => setSendModalOpen(false)}>
                                    Cancelar
                                </Button>
                                <Button onClick={handleMarkAsSent} className="bg-blue-600 hover:bg-blue-700">
                                    <CheckCircle className="w-4 h-4 mr-2" />
                                    Confirmar
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>

                    {/* Modal de historial */}
                    <Dialog open={historyModalOpen} onOpenChange={setHistoryModalOpen}>
                        <DialogContent className="sm:max-w-[600px]">
                            <DialogHeader>
                                <DialogTitle className="text-xl font-bold flex items-center gap-2">
                                    <History className="w-5 h-5 text-blue-600" />
                                    Historial de Envíos
                                </DialogTitle>
                                <DialogDescription>
                                    Cliente: <span className="font-semibold">{selectedClientForHistory?.clientName}</span>
                                </DialogDescription>
                            </DialogHeader>
                            <div className="py-4 max-h-[400px] overflow-y-auto">
                                {selectedClientForHistory?.fullClient?.price_increase_notifications?.length > 0 ? (
                                    <div className="space-y-3">
                                        {[...selectedClientForHistory.fullClient.price_increase_notifications]
                                            .sort((a, b) => new Date(b.sent_date) - new Date(a.sent_date))
                                            .map((notification, index) => (
                                                <Card key={index} className="p-4 border border-slate-200">
                                                    <div className="flex items-start justify-between">
                                                        <div className="space-y-1">
                                                            <p className="font-semibold text-slate-900">
                                                                {format(new Date(notification.sent_date), 'd MMMM yyyy', { locale: es })}
                                                            </p>
                                                            <p className="text-sm text-slate-600">
                                                                {notification.notes || 'Sin notas'}
                                                            </p>
                                                        </div>
                                                        <div className="text-xs text-slate-500">
                                                            {Math.floor((new Date() - new Date(notification.sent_date)) / (1000 * 60 * 60 * 24 * 30))} meses
                                                        </div>
                                                    </div>
                                                </Card>
                                            ))}
                                    </div>
                                ) : (
                                    <div className="text-center py-8 text-slate-500">
                                        <History className="w-12 h-12 mx-auto mb-3 opacity-30" />
                                        <p>No hay historial de envíos</p>
                                    </div>
                                )}
                            </div>
                            <DialogFooter>
                                <Button variant="outline" onClick={() => setHistoryModalOpen(false)}>
                                    Cerrar
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                </>
            )}

        </div>
    );
}