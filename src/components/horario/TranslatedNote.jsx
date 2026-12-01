import React, { useState } from "react";
import { Languages, Loader2 } from "lucide-react";
import { getCachedTranslation, requestTranslation } from "./noteTranslation";

export default function TranslatedNote({
    text,
    textClassName = "text-slate-700",
    className = ""
}) {
    const [translation, setTranslation] = useState(null);
    const [isOpen, setIsOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);

    if (!text || !text.trim()) return null;

    const handleToggle = async () => {
        if (isOpen) {
            setIsOpen(false);
            return;
        }

        setIsOpen(true);
        if (translation) return;

        const cached = getCachedTranslation(text);
        if (cached) {
            setTranslation(cached);
            return;
        }

        setIsLoading(true);
        try {
            setTranslation(await requestTranslation(text));
        } catch (error) {
            setTranslation(null);
        } finally {
            setIsLoading(false);
        }
    };

    const showTranslation = translation?.text_es?.trim() && !translation.same_language;

    return (
        <div className={className}>
            <p className={`whitespace-pre-wrap ${textClassName}`}>{text}</p>

            <button
                type="button"
                onClick={handleToggle}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-50"
            >
                {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3" />}
                {isOpen ? "Ocultar traducción" : "Ver traducción al español"}
            </button>

            {isOpen && !isLoading && (
                <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5">
                    {showTranslation ? (
                        <p className="whitespace-pre-wrap text-sm text-indigo-900">{translation.text_es}</p>
                    ) : (
                        <p className="text-sm text-indigo-900">
                            {translation ? "La nota ya está en español." : "No se pudo obtener la traducción."}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}