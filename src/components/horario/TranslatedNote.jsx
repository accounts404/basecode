import React, { useEffect, useState } from "react";
import { Languages } from "lucide-react";
import { getCachedTranslation, requestTranslation } from "./noteTranslation";

export default function TranslatedNote({
    text,
    textClassName = "text-slate-700",
    className = ""
}) {
    const [translation, setTranslation] = useState(() => getCachedTranslation(text));

    useEffect(() => {
        if (!text || !text.trim()) {
            setTranslation(null);
            return;
        }

        const cached = getCachedTranslation(text);
        if (cached) {
            setTranslation(cached);
            return;
        }

        let active = true;
        setTranslation(null);
        requestTranslation(text)
            .then((result) => { if (active) setTranslation(result); })
            .catch(() => {});

        return () => { active = false; };
    }, [text]);

    if (!text || !text.trim()) return null;

    const showTranslation = translation?.text_es?.trim() && !translation.same_language;

    return (
        <div className={className}>
            <p className={`whitespace-pre-wrap ${textClassName}`}>{text}</p>

            {showTranslation && (
                <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5">
                    <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-700 mb-1">
                        <Languages className="w-3 h-3" />
                        Traducción al español
                    </p>
                    <p className="whitespace-pre-wrap text-sm text-indigo-900">{translation.text_es}</p>
                </div>
            )}
        </div>
    );
}