import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Client } from '@/entities/Client';
import { FixedCost } from '@/entities/FixedCost';
import { PricingThreshold } from '@/entities/PricingThreshold';
import { User } from '@/entities/User';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Activity } from 'lucide-react';
import { fetchAllPages } from '@/lib/rentabilidadData';
import RentabilityAnalysisTab from '../components/rentabilidad/RentabilityAnalysisTab';
import PricingFrequencyTab from '../components/rentabilidad/PricingFrequencyTab';
import SuperannuationTab from '../components/rentabilidad/SuperannuationTab';

export default function RentabilidadPage() {
    const [clients, setClients] = useState([]);
    const [allFixedCosts, setAllFixedCosts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [sortColumn, setSortColumn] = useState('realMargin');
    const [sortDirection, setSortDirection] = useState('desc');
    const [pricingThresholds, setPricingThresholds] = useState([]);
    const [trainingClientId, setTrainingClientId] = useState(null);

    const queryClient = useQueryClient();

    // Paginación por cursor: la paginación por saltos perdía registros cuando varios
    // comparten la misma fecha de creación (clientes activos desaparecían del análisis).
    const loadAllRecords = async (entity) => fetchAllPages(entity, {});

    const { data: rentabilidadData, isLoading: isLoadingQuery, isError: isQueryError } = useQuery({
        queryKey: ['rentabilidad-base'],
        queryFn: async () => {
            const [clientsData, thresholdsData, fixedCostsData] = await Promise.all([
                loadAllRecords(Client),
                loadAllRecords(PricingThreshold),
                loadAllRecords(FixedCost),
            ]);

            const trainingClient = (clientsData || []).find(c => c.name === 'TRAINING' || c.client_type === 'training');

            return {
                clientsData: clientsData || [],
                thresholdsData: thresholdsData || [],
                fixedCostsData: fixedCostsData || [],
                trainingClientId: trainingClient?.id || null,
            };
        },
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    useEffect(() => {
        if (rentabilidadData) {
            setClients(rentabilidadData.clientsData);
            setPricingThresholds(rentabilidadData.thresholdsData);
            setAllFixedCosts(rentabilidadData.fixedCostsData);
            setTrainingClientId(rentabilidadData.trainingClientId);
        }
    }, [rentabilidadData]);

    useEffect(() => {
        setLoading(isLoadingQuery);
        if (isQueryError) setError("No se pudieron cargar los datos.");
    }, [isLoadingQuery, isQueryError]);

    const loadAllInitialData = () => {
        queryClient.invalidateQueries({ queryKey: ['rentabilidad-base'] });
    };

    useEffect(() => {
        // no-op: reemplazado por useQuery
    }, []);

    const handleSort = (column) => {
        if (sortColumn === column) {
            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            setSortColumn(column);
            setSortDirection('desc');
        }
    };

    const handleThresholdsSaved = () => {
        loadAllInitialData();
    };

    if (loading) return <div className="p-8 flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-700"></div></div>;
    if (error) return <div className="p-8 text-red-700 text-center font-medium">{error}</div>;

    const clientsForPricingAnalysis = clients.filter(c => c.id !== trainingClientId);

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-100 p-6 md:p-10">
            <div className="max-w-[1920px] mx-auto">
                <div className="mb-10">
                    <div className="flex items-center gap-4 mb-3">
                        <div className="p-3 bg-gradient-to-br from-blue-600 to-blue-700 rounded-xl shadow-lg">
                            <Activity className="w-7 h-7 text-white" />
                        </div>
                        <div>
                            <h1 className="text-4xl font-bold text-slate-900 tracking-tight">Análisis de Rentabilidad</h1>
                            <p className="text-slate-600 mt-1 text-lg font-light">Evaluación financiera detallada por cliente y período</p>
                        </div>
                    </div>
                </div>

                <Tabs defaultValue="monthly" className="space-y-6">
                    <TabsList className="grid w-full max-w-3xl grid-cols-3">
                        <TabsTrigger value="monthly">Análisis Mensual</TabsTrigger>
                        <TabsTrigger value="pricing">Precios por Frecuencia</TabsTrigger>
                        <TabsTrigger value="superannuation">Superannuation</TabsTrigger>
                    </TabsList>

                    <TabsContent value="monthly" className="space-y-6">
                        <RentabilityAnalysisTab 
                            clients={clients}
                            allFixedCosts={allFixedCosts}
                            trainingClientId={trainingClientId}
                            sortColumn={sortColumn}
                            sortDirection={sortDirection}
                            handleSort={handleSort}
                        />
                    </TabsContent>

                    <TabsContent value="pricing" className="space-y-6">
                        <PricingFrequencyTab 
                            clients={clientsForPricingAnalysis}
                            pricingThresholds={pricingThresholds}
                            onThresholdsSaved={handleThresholdsSaved}
                        />
                    </TabsContent>

                    <TabsContent value="superannuation" className="space-y-6">
                        <SuperannuationTab />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}